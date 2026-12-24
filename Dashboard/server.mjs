import { exec, execSync } from 'node:child_process';
import dotenv from 'dotenv';
import express from 'express';
import session from 'express-session';
import os from 'os';
import path from 'path';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { Resolver } from 'node:dns/promises';
import https from 'node:https';

dotenv.config({path: 'settings.env'})
const app = express();
app.set('trust proxy', true);
const port = 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('login'));
app.use(express.static('dashboard'))

const cookieSecure = String(process.env.COOKIE_SECURE).trim().toLowerCase() === 'true';
//Session Settings
const ADMIN_USER = process.env.ADMIN_USER;
const ADMIN_PASS = process.env.ADMIN_PASS;
const SESSION_SECRET = process.env.SESSION_SECRET;
if(!SESSION_SECRET || !ADMIN_USER || !ADMIN_PASS){
    console.error('Missing SESSION_SECRET in enviroment!');
    process.exit(1);
};
const sessionCookieConfig = {
    maxAge: 30 * 60 * 1000,
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure
}
app.use(session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: sessionCookieConfig
}));
//Login Rate Limit 5 wrong logins on 15 min
const loginAttempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function checkLoginRateLimit(req, res, next) {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const entry = loginAttempts.get(ip);

    if (entry && now - entry.firstAttempt < WINDOW_MS && entry.count >= MAX_ATTEMPTS) {
        const waitSec = Math.ceil((WINDOW_MS - (now - entry.firstAttempt)) / 1000);
        return res.status(429).send(`Too many login attempts; please try again later: ${waitSec} `);
    }
    next();
}
function recordFailedLogin(ip) {
    const now = Date.now();
    const entry = loginAttempts.get(ip);
    if (!entry || now - entry.firstAttempt >= WINDOW_MS) {
        loginAttempts.set(ip, { count: 1, firstAttempt: now });
    } else {
        entry.count += 1;
    }
}
function clearLoginAttempts(ip) {
    loginAttempts.delete(ip);
}
app.use('/api/', (req, res, next) => {
    if(!req.session.authenticated) {
        return res.status(403).json({error: 'Unauthorized'});
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        if (req.get('X-Requested-With') !== 'XMLHttpRequest') {
            return res.status(403).json({ error: 'Missing CSRF header' });
        }
    }
    next();
})
app.get('/api/admin/logs',  async (req,res) => {

    try {
        const logPath = path.join(process.cwd(), 'log.txt');
        const limit = Math.min(Math.max(Number(req.query.lines) || 100, 1), 500);
        const raw = await fsPromises.readFile(logPath, 'utf8');
        const lines = raw.split(/\r?\n/).filter(Boolean).slice(-limit);
        res.json({ ok: true, lines });
    } catch (err) {
        if (err.code === 'ENOENT') {
            return res.json({ ok: true, lines: ['log.txt was not make'] });
        }
        res.status(500).json({ ok: false, error: 'Error been read' });
    }
});
app.get('/', (req, res) => {
    if(req.session.authenticated) {
        return res.redirect('/dashboard');
    }

    res.sendFile(path.resolve('login/index.html'));
});
app.get('/dashboard.html', (req, res)=>{
    res.redirect('/dashboard')
});
app.get('/dashboard', (req, res)=>{
    if(!req.session.authenticated){
        return res.redirect('/index.html');
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    res.sendFile(path.resolve('dashboard.html'));  
});

//login
app.post('/dashboard', checkLoginRateLimit, (req,res)=>{
    let username = req.body.name;
    let pw = req.body.password;

    if(username === ADMIN_USER  && pw === ADMIN_PASS ){
        clearLoginAttempts(req.ip);
        req.session.authenticated = true;
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        
        const logMessage = `[${new Date().toISOString()}] successful login from IP: ${req.ip}\n`;
        fs.appendFile('log.txt', logMessage, (err) => {
            if (err) console.error('Error been write Error:', err);
        });
        return res.redirect('/dashboard');
    }

    else{
        recordFailedLogin(req.ip);
        const logMessage = `[${new Date().toISOString()}] incorrect login from IP: ${req.ip} \n`;
        fs.appendFile('log.txt', logMessage, (err) => {
            if (err) console.error('Error been write Error:', err);
        });

        res.sendFile(path.resolve('error.html'))
    }
});
//logout
app.post('/logout', (req,res)=>{
    req.session.destroy((err) => {
        if(err){
            console.error('Logout error:', err)
        };
        res.clearCookie('connect.sid', sessionCookieConfig);
        return res.redirect('/');
    });
});
//System info 
app.post('/api/system-info', async (req, res) => {
   
    let diskInfo = 'N/A';
    try {
        const dfOutput = execSync('df -h /').toString();
        const lines = dfOutput.trim().split('\n');
        if (lines.length > 1) {
            const parts = lines[1].split(/\s+/);
            diskInfo = `${parts[2]} / ${parts[1]} (${parts[4]})`;
        }
    } catch (e) {
        console.error('Disk read error:', e)
    }
    const ramPercent = (((os.totalmem() - os.freemem()) / os.totalmem()) * 100).toFixed(1);

    let temp = 'N/A';
    try {
        const output = execSync("cat /sys/class/thermal/thermal_zone*/temp").toString().trim().split('\n');
        const maxRaw = Math.max(...output.map(v => parseFloat(v) || 0));
        if (maxRaw > 0) {
            temp = `${(maxRaw > 1000 ? maxRaw / 1000 : maxRaw).toFixed(1)} °C`;
        }
    } catch {
        temp = 'N/A';
    }

    //Check Services: SSH, SMB, ...
    let sshstatus = 'stopped🔴';
    let smbstatus = 'stopped🔴';
    //check ssh:
    try{
        const sshCheck = execSync('systemctl is-active ssh').toString().trim();
        if(sshCheck === 'active') sshstatus = 'running🟢';
    } catch(e){
        sshstatus = 'stopped🔴';
    }
    //Check smb:
    try{
        const smbCheck = execSync('systemctl is-active smbd').toString().trim();
        if(smbCheck === 'active') smbstatus = 'running🟢';
    }catch(e){
        smbstatus = 'stopped🔴';
    }
    //Check my website on port 80/443:
    let websitecheck = 'Offline🔴';
<<<<<<< HEAD
    try {
        const ressite = await fetch('http://127.0.0.1:80',{
            method: 'GET',
            signal: AbortSignal.timeout(2000)
=======
    function checkMainSite(timeoutMs = 2000) {
        return new Promise((resolve) => {
            const req = https.request(
            {
                hostname: '127.0.0.1',
                port: 443,
                path: '/',
                method: 'GET',
                rejectUnauthorized: false, 
                timeout: timeoutMs,
            },
            (res) => {
                res.resume();
                const code = res.statusCode ?? 0;
                resolve(code >= 200 && code < 400);
            }
            );

            req.on('timeout', () => {
                req.destroy();
                resolve(false);
            });
            req.on('error', () => resolve(false));
            req.end();
>>>>>>> 68d98c2 (Fix function check my Website on port 443)
        });
    }
    if (await checkMainSite(2000)) {
        websitecheck = 'Online🟢';
    }
    //DNScrypt Status:
    let dnscryptInfo = 'stopped🔴';
    try {
        const dnsCheck = execSync('systemctl is-active dnscrypt-proxy').toString().trim();
        if(dnsCheck === 'active') dnscryptInfo = 'running🟢';
    } catch (e) {
        dnscryptInfo = 'stopped🔴'
    }

    res.json({
        cpuPercent: os.loadavg()[0].toFixed(2),
        ramPercent: ramPercent,
        totalMemory: os.totalmem(),
        freeMemory: os.freemem(),
        uptime: os.uptime(),           
        cpus: os.cpus().length,
        cpuname: os.cpus()[0].model,                 
        hostname: os.hostname(),
        platform: os.platform(),         
        architecture: os.arch(),
        temp: temp,
        disk: diskInfo,
        services: {
            ssh: sshstatus,
            smb: smbstatus,
            web: websitecheck,
            dns: dnscryptInfo,
        },
    });
}); 
//Restart Services
const allowServices = ['ssh', 'smbd', 'dnscrypt-proxy'];
app.post('/api/restartservices', (req, res) => {
    const {service} = req.body;
    if(!allowServices.includes(service)){
        return res.status(400).json({ error: 'Invalid service' });
    }
    exec(`sudo systemctl restart ${service}`, (error) => {
        if(error){
            console.error(`Failed to restart ${service}:`, error);
            return res.status(500).json({error: `Failed to restart ${service}`});
        }
        res.json({message: `${service} has restart!`})
    });
});
//health backend
app.get('/api/health', async (req,res) =>{

    // Failed systemd units
    let failedUnits = [];
    try {
        const out = execSync('systemctl --failed --no-legend --plain').toString().trim();
        if (out) {
            failedUnits = out.split('\n').map(line => line.trim().split(/\s+/)[0]);
        }
    } catch {
        failedUnits = ['check-failed'];
    }

    // DNScrypt test
    let dnscryptOk = false;
    try {
        const resolver = new Resolver({ timeout: 2000, tries: 1 });
        resolver.setServers([process.env.DNSCRYPT_SERVER]);
        await resolver.resolve4('google.com');
        dnscryptOk = true;
    } catch {
        dnscryptOk = false;
    }

    res.json({
        ok: failedUnits.length === 0 && dnscryptOk,
        failedUnits,
        dnscryptResolving: dnscryptOk
    }); 
});
//button reboot
app.post('/api/reboot', (req, res) => {
    res.json({ message: 'System has rebooted!' });

    setTimeout(() => {
        exec('sudo /sbin/reboot', (error) => {
            if (error) {
                console.log('Error has been Reboot error:', error);
            }
        });
    }, 2000);
});
//button shutdown
app.post('/api/shutdown', (req, res) => {
    res.json({ message: 'System was Shutdown' });

    setTimeout(() => {
        exec('sudo /sbin/shutdown -h now', (error) => {
            if (error) {
                console.log('Error has been Shutdown error: ', error);
            }
        });
    }, 2000);
});
//server start
app.listen(port, '127.0.0.1', () => {
    console.log('############################');
    console.log('############################');
    console.log('############################');
    console.log('## Dashboard was running! ##');
    console.log('####### Version 3.2 ########');
    console.log('############################');
    console.log('############################');
    console.log('############################');

    //write when get started in the log.txt
    const logMessage = `[${new Date().toISOString()}] Dashboard get start.... \n`;
    fs.appendFile('log.txt', logMessage, (err) => {
        if (err) console.error('Error been write Error:', err);
    });
});

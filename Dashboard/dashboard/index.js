const apiHeaders = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
};

function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
}
        async function loadHealth() {
            try {
                const res = await fetch('/api/health');
                const data = await res.json();
                document.getElementById('health-dns').textContent = data.dnscryptResolving ? 'DNS Test was successful! ' : 'DNS Test was not successful! ';
                document.getElementById('units').textContent = data.failedUnits.length ? data.failedUnits.join('\n') : 'No Failed Units!';
            } catch {
                document.getElementById('health-dns').textContent = 'Error 🔴';
            }
        }
        async function restartServices(serviceName) {
            try {
                const sendInquiry = await fetch('/api/restartservices',{
                    method: 'POST',
                    headers: apiHeaders,
                    body: JSON.stringify({service: serviceName})
                });
                const data = await sendInquiry.json();

                if (!sendInquiry.ok) {
                    alert(data.error || 'Restart failed');
                    return;
                }

                alert(data.message);
                if (typeof datafromOS === 'function') {
                    datafromOS();
                }
            } catch (err) { 
                console.log('Error:', err)
                alert('Network error while restarting service');
            }
        }

        async function reboot() {
            const answer = confirm("Reboot?");
            if (!answer) return;

            try {
                const response = await fetch('/api/reboot', {
                    method: 'POST',
                    headers: apiHeaders
                });
                const data = await response.json();
                alert(data.message);
            } catch (err) {
                console.error('Reboot was not successful: ', err);
                alert('Error: Command could not be sent.');
            }
        }

        async function shutdown() {
            const shutdownque = confirm('Shutdown?');
            if (!shutdownque) return;

            try {
                const response = await fetch('/api/shutdown', {
                    method: 'POST',
                    headers: apiHeaders
                });
                const data = await response.json();
                alert(data.message);
            } catch (err) {
                console.error('Shutdown has an error: ', err);
                alert('Error: Command could not be sent.');
            }
        }

        async function datafromOS() {
            try {
                let datafromfetch = await fetch('/api/system-info', {
                    method: 'POST',
                    headers: apiHeaders
                });
                const data = await datafromfetch.json();

                function formatUptime(seconds) {
                    const d = Math.floor(seconds / (3600 * 24));
                    const h = Math.floor((seconds % (3600 * 24)) / 3600);
                    const m = Math.floor((seconds % 3600) / 60);
                    const s = Math.floor(seconds % 60);

                    return `${d}d ${h}h ${m}m ${s}s`;
                }

                const freeram = (data.freeMemory / (1024 ** 3)).toFixed(1);
                const totalram = (data.totalMemory / (1024 ** 3)).toFixed(1);

                document.getElementById('uptime').textContent = formatUptime(data.uptime);
                document.getElementById('free').textContent = `Free RAM: ${freeram} GB`;

                document.getElementById('ram-last').textContent = `Ram Used: ${data.ramPercent}%`;
                document.getElementById('cpu').textContent = `${data.cpuname} x ${data.cpus}`;

                document.getElementById('platform').textContent = `${data.platform} ${data.architecture}`;
                document.getElementById('temp').textContent = `CPU Last: ${data.cpuPercent} Temp: ${data.temp}`;

                document.getElementById('disk').textContent = data.disk;
                document.getElementById('name2').textContent = data.hostname;

                document.getElementById('sshstatus').textContent = `${data.services.ssh}`;
                document.getElementById('status').textContent = `${data.services.smb}`;

                document.getElementById('websitestatus').innerText = `${data.services.web}`;
                document.getElementById('dns').innerText = `${data.services.dns}`;

                document.getElementById('totalram').innerText = `Total RAM: ${totalram} GB`;
                        
            } catch (error) {
                console.error('Error fetching data from Server:', error);
            }
        } 
        
        function Goto(divids){
            document.getElementById('dashboard').style.display = 'none';
            document.getElementById('shutdown').style.display = 'none';
            document.getElementById('monitor').style.display = 'none';
            document.getElementById('health').style.display = 'none';

            if(divids){
                document.getElementById(divids).style.display = 'flex';
            }
            if(divids === 'shutdown'){
                loadAdminLogs(100);
            }
        }

        async function loadAdminLogs(lines = 100) {
            const logBox = document.getElementById('logs');
            if (!logBox) return;

            try {
                const res = await fetch(`/api/admin/logs?lines=${lines}`);
                const data = await res.json();
                if (!data.ok) {
                    logBox.textContent = data.error || 'Log have not load.';
                    return;
                }
                logBox.textContent = data.lines.join('\n');
                logBox.scrollTop = logBox.scrollHeight;
            } catch (err) {
                console.error('Error loading logs:', err);
                logBox.textContent = 'Error been load.';
            }
        }
        loadHealth();
        datafromOS();
        setInterval(loadHealth,15000);
        setInterval(datafromOS, 2000);
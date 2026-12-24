# Conbox30-Server Setup

This  is my learning with my Server (Updated: Dec 2026).

Server ASCII:    
Client:    
|--> Samba (IP-restricted) --> private / guest folders   
|--> Nginx (443, 5001, IP allowlist) --> Main page / Dashboard (3000) 

Server:   
|--> DNSCrypt --> Encrypted DNS    

## Server Info
OS: Ubuntu 26 Server   
Services: Nginx, Samba, dnscrypt-proxy, Own Dashboard.  
And now it has a settings.env file to simpler add username, pw, like so thinks

This Setup is for people who want self-hosted services and a private NAS they can configure and host themselves, instead of paying monthly to companies like Google, Apple, or Microsoft.

## Dashboard Demo
```bash
https://conbox30.github.io/
```

If you have questions, write in Issues
  
To generate a self-signed SSL certificate for HTTPS:
```bash
sudo openssl req -x509 -nodes -days 365 -newkey rsa:2048 -keyout /etc/ssl/private/nginx-selfsigned.key -out /etc/ssl/certs/nginx-selfsigned.crt
```

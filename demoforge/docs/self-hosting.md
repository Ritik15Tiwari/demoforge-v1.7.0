# Self-hosting on a VPS (Ubuntu + Docker)

1. Create an Ubuntu 22.04/24.04 server with at least 2 GB RAM (pick a region near your users, e.g. Mumbai).
2. DNS: add an A record  demo.yourcompany.com -> server IP  (if on Cloudflare DNS, set it to "DNS only").
3. From your PC:   scp demoforge.zip root@SERVER_IP:/opt/   (or git clone your repo on the server)
4. SSH in:         ssh root@SERVER_IP
5. Install tools:  curl -fsSL https://get.docker.com | sh ; apt install -y unzip
6. Firewall:       ufw allow OpenSSH ; ufw allow 80,443/tcp ; ufw --force enable
7. Unpack:         cd /opt && unzip demoforge.zip && cd demoforge
8. Settings:       cp .env.example .env && nano .env
                   (set ACCESS_KEY, PUBLIC_URL=https://demo.yourcompany.com, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID)
9. Domain:         nano Caddyfile   (replace demo.yourcompany.com)
10. Start:         docker compose up -d --build      (first build takes 3-6 minutes)
11. Open:          https://demo.yourcompany.com

Logs:    docker compose logs -f app
Update:  upload new files, then  docker compose up -d --build
Backup:  copy /opt/demoforge/output and /opt/demoforge/data regularly

Notes
- Set ACCESS_KEY. The generator fetches arbitrary URLs and must not be open to the internet.
- Only /demo/... and the UI are served; keep the server behind HTTPS (the Caddyfile does this automatically).
- Ephemeral hosts (free tiers that sleep or wipe disks) are a poor fit: the deployed-links list lives in ./data.

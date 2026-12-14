<?php

namespace Convoy\Services\Servers;

class AppCatalog
{
    /**
     * Complete curated 1-click app catalog for Web Hosting, Pterodactyl/Game,
     * Trading/Forex, Speed RDP, and VPN/DevOps.
     */
    public static function all(): array
    {
        return [
            /* ==================== PTERODACTYL & CONTAINERS ==================== */
            [
                'id' => 'pterodactyl-panel',
                'name' => 'Pterodactyl Panel',
                'category' => 'pterodactyl',
                'category_label' => 'Pterodactyl & Containers',
                'platforms' => ['linux'],
                'description' => 'Full game server management panel with Nginx, PHP, MariaDB, Redis, and optional Let\'s Encrypt SSL.',
                'est_time' => '3–5 min',
                'fields' => [
                    ['key' => 'DOMAIN', 'label' => 'Panel Domain / FQDN', 'placeholder' => 'panel.yourdomain.com', 'required' => true],
                    ['key' => 'EMAIL', 'label' => 'Admin Email', 'placeholder' => 'admin@yourdomain.com', 'required' => true],
                    ['key' => 'ADMIN_USER', 'label' => 'Admin Username', 'placeholder' => 'admin', 'default' => 'admin', 'required' => true],
                    ['key' => 'ADMIN_PASS', 'label' => 'Admin Password', 'type' => 'password', 'placeholder' => 'Strong password', 'required' => true],
                ],
                'post_install' => 'Access your Pterodactyl Panel at https://{{DOMAIN}} (or http://{{DOMAIN}} if DNS is pending).',
                'check_linux' => '[ -d /var/www/pterodactyl ]',
                'script_linux' => <<<'SH'
set -e
export DEBIAN_FRONTEND=noninteractive
echo "==> Updating packages & installing prerequisites..."
apt-get update -y && apt-get install -y curl sudo gnupg ca-certificates lsb-release
echo "==> Launching official pterodactyl-installer (unattended panel)..."
export ASSUME_SSL=true
export CONFIGURE_LETSENCRYPT=true
export CONFIGURE_FIREWALL=false
export FQDN="${PARAM_DOMAIN}"
export EMAIL="${PARAM_EMAIL}"
export user_email="${PARAM_EMAIL}"
export user_username="${PARAM_ADMIN_USER:-admin}"
export user_firstname="Admin"
export user_lastname="User"
export user_password="${PARAM_ADMIN_PASS}"
bash <(curl -s https://pterodactyl-installer.se) --panel
echo "==> Pterodactyl Panel installation finished."
SH,
            ],
            [
                'id' => 'pterodactyl-wings',
                'name' => 'Pterodactyl Wings (Node Daemon)',
                'category' => 'pterodactyl',
                'category_label' => 'Pterodactyl & Containers',
                'platforms' => ['linux'],
                'description' => 'Installs Docker + Pterodactyl Wings daemon so you can attach this VPS as a game server node.',
                'est_time' => '2–3 min',
                'fields' => [],
                'post_install' => 'Run your node auto-deploy command from Pterodactyl Admin -> Nodes -> Configuration, then: systemctl enable --now wings',
                'check_linux' => 'command -v wings >/dev/null 2>&1',
                'script_linux' => <<<'SH'
set -e
export DEBIAN_FRONTEND=noninteractive
echo "==> Installing Docker Engine..."
curl -sSL https://get.docker.com/ | CHANNEL=stable bash
systemctl enable --now docker
echo "==> Installing Pterodactyl Wings binary..."
mkdir -p /etc/pterodactyl
ARCH=$(uname -m)
[ "$ARCH" = "x86_64" ] && WARCH="amd64" || WARCH="arm64"
curl -L -o /usr/local/bin/wings "https://github.com/pterodactyl/wings/releases/latest/download/wings_linux_${WARCH}"
chmod u+x /usr/local/bin/wings
cat <<'UNIT' > /etc/systemd/system/wings.service
[Unit]
Description=Pterodactyl Wings Daemon
After=docker.service
Requires=docker.service
PartOf=docker.service

[Service]
User=root
WorkingDirectory=/etc/pterodactyl
LimitNOFILE=4096
PIDFile=/var/run/wings/daemon.pid
ExecStart=/usr/local/bin/wings
Restart=on-failure
StartLimitInterval=180
StartLimitBurst=30
RestartSec=5s

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
echo "==> Wings installed! Paste your node config into /etc/pterodactyl/config.yml and run: systemctl enable --now wings"
SH,
            ],
            [
                'id' => 'docker-portainer',
                'name' => 'Docker + Portainer CE',
                'category' => 'pterodactyl',
                'category_label' => 'Pterodactyl & Containers',
                'platforms' => ['linux'],
                'description' => 'Installs Docker Engine, Docker Compose plugin, and Portainer web UI for managing containers.',
                'est_time' => '1–2 min',
                'fields' => [],
                'post_install' => 'Open Portainer UI at https://<SERVER-IP>:9443 to create your admin account.',
                'check_linux' => 'docker ps --format "{{.Names}}" 2>/dev/null | grep -qx portainer',
                'script_linux' => <<<'SH'
set -e
export DEBIAN_FRONTEND=noninteractive
if ! command -v docker >/dev/null 2>&1; then
  echo "==> Installing Docker Engine..."
  curl -fsSL https://get.docker.com | bash
fi
systemctl enable --now docker
echo "==> Deploying Portainer CE container on port 9443..."
docker volume create portainer_data
docker rm -f portainer >/dev/null 2>&1 || true
docker run -d -p 8000:8000 -p 9443:9443 --name portainer --restart=always \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v portainer_data:/data portainer/portainer-ce:latest
echo "==> Portainer is live on https://$(hostname -I | awk '{print $1}'):9443"
SH,
            ],
            [
                'id' => 'coolify',
                'name' => 'Coolify (Self-Hosted PaaS)',
                'category' => 'pterodactyl',
                'category_label' => 'Pterodactyl & Containers',
                'platforms' => ['linux'],
                'description' => 'Open-source Vercel/Heroku alternative to deploy Next.js, Node, Laravel, Docker & databases from Git.',
                'est_time' => '2–4 min',
                'fields' => [],
                'post_install' => 'Open Coolify dashboard at http://<SERVER-IP>:8000 to finish setup.',
                'check_linux' => '[ -d /data/coolify ]',
                'script_linux' => <<<'SH'
set -e
echo "==> Installing Coolify..."
curl -fsSL https://cdn.coollabs.io/coolify/install.sh | bash
echo "==> Coolify is ready on http://$(hostname -I | awk '{print $1}'):8000"
SH,
            ],
            [
                'id' => 'nodejs-pm2',
                'name' => 'Node.js 20 LTS + PM2',
                'category' => 'pterodactyl',
                'category_label' => 'Pterodactyl & Containers',
                'platforms' => ['linux'],
                'description' => 'Production Node.js 20 LTS runtime with npm, yarn, and PM2 process manager with startup persistence.',
                'est_time' => '1 min',
                'fields' => [],
                'post_install' => 'Node.js & PM2 installed. Use "pm2 start app.js" and "pm2 save".',
                'check_linux' => 'command -v pm2 >/dev/null 2>&1',
                'script_linux' => <<<'SH'
set -e
export DEBIAN_FRONTEND=noninteractive
if command -v apt-get >/dev/null 2>&1; then apt-get update -y && apt-get install -y curl ca-certificates gnupg && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs; else PM=$(command -v dnf || command -v yum); curl -fsSL https://rpm.nodesource.com/setup_20.x | bash - && $PM install -y nodejs; fi
npm install -g pm2 yarn
pm2 startup systemd -u root --hp /root || true
node -v && npm -v && pm2 -v
echo "==> Node.js 20 LTS + PM2 ready!"
SH,
            ],

            /* ==================== WEB HOSTING PANELS ==================== */
            [
                'id' => 'aapanel',
                'name' => 'aaPanel Hosting Panel',
                'category' => 'hosting',
                'category_label' => 'Web Hosting',
                'platforms' => ['linux'],
                'description' => 'Popular web hosting control panel with 1-click Nginx/Apache, PHP versions, MySQL, SSL, and file manager.',
                'est_time' => '2–4 min',
                'fields' => [],
                'post_install' => 'Check the panel login URL, username, and password printed at the end of the install log.',
                'check_linux' => '[ -d /www/server/panel ]',
                'script_linux' => <<<'SH'
set -e
export DEBIAN_FRONTEND=noninteractive
echo "==> Downloading aaPanel installer..."
URL=https://www.aapanel.com/script/install_7.0_en.sh
curl -ksSO "$URL"
echo "y" | bash install_7.0_en.sh aapanel
rm -f install_7.0_en.sh
echo "==> aaPanel installation complete!"
SH,
            ],
            [
                'id' => 'cyberpanel',
                'name' => 'CyberPanel (OpenLiteSpeed)',
                'category' => 'hosting',
                'category_label' => 'Web Hosting',
                'platforms' => ['linux'],
                'description' => 'High-speed OpenLiteSpeed web hosting panel with LSCache, WordPress staging, DNS, and mail.',
                'est_time' => '5–8 min',
                'fields' => [
                    ['key' => 'ADMIN_PASS', 'label' => 'Admin Password', 'type' => 'password', 'placeholder' => 'Strong admin password', 'required' => true],
                ],
                'post_install' => 'Login at https://<SERVER-IP>:8090 with username "admin" and your chosen password.',
                'check_linux' => '[ -d /usr/local/CyberCP ]',
                'script_linux' => <<<'SH'
set -e
export DEBIAN_FRONTEND=noninteractive
echo "==> Starting CyberPanel unattended installation..."
sh <(curl -s https://cyberpanel.net/install.sh) -p "${PARAM_ADMIN_PASS}" -v ols -f -y
echo "==> CyberPanel installed on port 8090."
SH,
            ],
            [
                'id' => 'hestiacp',
                'name' => 'HestiaCP Web Panel',
                'category' => 'hosting',
                'category_label' => 'Web Hosting',
                'platforms' => ['linux'],
                'description' => 'Fast, lightweight open-source hosting control panel for Ubuntu/Debian with Nginx, PHP-FPM, Mail, and SSL.',
                'est_time' => '4–6 min',
                'fields' => [
                    ['key' => 'HOSTNAME', 'label' => 'Panel Hostname', 'placeholder' => 'cp.yourdomain.com', 'required' => true],
                    ['key' => 'EMAIL', 'label' => 'Admin Email', 'placeholder' => 'admin@yourdomain.com', 'required' => true],
                    ['key' => 'ADMIN_PASS', 'label' => 'Admin Password', 'type' => 'password', 'placeholder' => 'Strong password', 'required' => true],
                ],
                'post_install' => 'Access HestiaCP at https://<SERVER-IP>:8083 with username "admin".',
                'check_linux' => '[ -d /usr/local/hestia ]',
                'script_linux' => <<<'SH'
set -e
export DEBIAN_FRONTEND=noninteractive
wget -q https://raw.githubusercontent.com/hestiacp/hestiacp/release/install/hst-install.sh -O /tmp/hst-install.sh
bash /tmp/hst-install.sh --interactive no --force \
  --hostname "${PARAM_HOSTNAME}" \
  --email "${PARAM_EMAIL}" \
  --password "${PARAM_ADMIN_PASS}"
rm -f /tmp/hst-install.sh
echo "==> HestiaCP installed on port 8083."
SH,
            ],
            [
                'id' => 'cloudpanel',
                'name' => 'CloudPanel v2',
                'category' => 'hosting',
                'category_label' => 'Web Hosting',
                'platforms' => ['linux'],
                'description' => 'Ultra-fast modern hosting panel built for PHP, Node.js, Python, and static sites on Nginx + MariaDB.',
                'est_time' => '2–3 min',
                'fields' => [],
                'post_install' => 'Open https://<SERVER-IP>:8443 to create your CloudPanel admin account.',
                'check_linux' => '[ -d /home/clp ]',
                'script_linux' => <<<'SH'
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -y && apt-get install -y curl wget sudo
curl -sS https://installer.cloudpanel.io/ce/v2/install.sh -o /tmp/cp_install.sh
DB_ENGINE=MARIADB_10.11 bash /tmp/cp_install.sh
rm -f /tmp/cp_install.sh
echo "==> CloudPanel v2 is live on https://$(hostname -I | awk '{print $1}'):8443"
SH,
            ],
            [
                'id' => 'lemp-stack',
                'name' => 'LEMP Stack (Nginx + PHP 8.2 + MariaDB + SSL)',
                'category' => 'hosting',
                'category_label' => 'Web Hosting',
                'platforms' => ['linux'],
                'description' => 'Clean production web stack: Nginx, PHP 8.2-FPM, Composer, MariaDB, and Certbot SSL.',
                'est_time' => '1–2 min',
                'fields' => [],
                'post_install' => 'Nginx web root is /var/www/html. Run "certbot --nginx" to issue free SSL certificates.',
                'check_linux' => 'command -v nginx >/dev/null 2>&1 && command -v mysql >/dev/null 2>&1',
                'script_linux' => <<<'SH'
set -e
export DEBIAN_FRONTEND=noninteractive
if command -v apt-get >/dev/null 2>&1; then apt-get update -y && apt-get install -y nginx mariadb-server certbot python3-certbot-nginx curl unzip && (apt-get install -y php-fpm php-mysql php-curl php-mbstring php-xml php-zip); else PM=$(command -v dnf || command -v yum); $PM install -y epel-release || true; $PM install -y nginx mariadb-server php-fpm php-mysqlnd php-xml php-mbstring certbot python3-certbot-nginx curl unzip; fi
systemctl enable --now nginx mariadb
echo "==> LEMP Stack installed successfully!"
SH,
            ],

            /* ==================== TRADING & ALGO / FOREX ==================== */
            [
                'id' => 'metatrader5',
                'name' => 'MetaTrader 5 (MT5)',
                'category' => 'trading',
                'category_label' => 'Trading & Forex',
                'platforms' => ['windows'],
                'description' => 'Official MetaQuotes MetaTrader 5 terminal installed silently for 24/7 EA & algo trading on Windows RDP.',
                'est_time' => '1–2 min',
                'fields' => [],
                'post_install' => 'MetaTrader 5 shortcut is ready on your Windows Desktop / Start Menu.',
                'check_windows' => 'Test-Path "C:\Program Files\MetaTrader 5\terminal64.exe"',
                'script_windows' => <<<'PS'
$ErrorActionPreference = "Stop"
Write-Output "==> Downloading official MetaTrader 5 installer..."
$installer = Join-Path $env:TEMP "mt5setup.exe"
Invoke-WebRequest -Uri "https://download.mql5.com/cdn/web/metaquotes.software.corp/mt5/mt5setup.exe" -OutFile $installer -UseBasicParsing
Write-Output "==> Running silent installation..."
Start-Process -FilePath $installer -ArgumentList "/auto" -Wait
Remove-Item -Path $installer -Force -ErrorAction SilentlyContinue
Write-Output "==> MetaTrader 5 installation completed!"
PS,
            ],
            [
                'id' => 'metatrader4',
                'name' => 'MetaTrader 4 (MT4)',
                'category' => 'trading',
                'category_label' => 'Trading & Forex',
                'platforms' => ['windows'],
                'description' => 'Official MetaTrader 4 trading platform installed silently for Forex bots and Expert Advisors.',
                'est_time' => '1–2 min',
                'fields' => [],
                'post_install' => 'MetaTrader 4 is installed and ready on your Windows Desktop.',
                'check_windows' => 'Test-Path "C:\Program Files (x86)\MetaTrader 4\terminal.exe"',
                'script_windows' => <<<'PS'
$ErrorActionPreference = "Stop"
Write-Output "==> Downloading MetaTrader 4 installer..."
$installer = Join-Path $env:TEMP "mt4setup.exe"
Invoke-WebRequest -Uri "https://download.mql5.com/cdn/web/metaquotes.software.corp/mt4/mt4setup.exe" -OutFile $installer -UseBasicParsing
Write-Output "==> Running silent installation..."
Start-Process -FilePath $installer -ArgumentList "/auto" -Wait
Remove-Item -Path $installer -Force -ErrorAction SilentlyContinue
Write-Output "==> MetaTrader 4 installation completed!"
PS,
            ],
            [
                'id' => 'tradingview-desktop',
                'name' => 'TradingView Desktop + Chrome',
                'category' => 'trading',
                'category_label' => 'Trading & Forex',
                'platforms' => ['windows'],
                'description' => 'Installs Google Chrome and TradingView Desktop for multi-chart real-time market monitoring.',
                'est_time' => '2 min',
                'fields' => [],
                'post_install' => 'Chrome & TradingView Desktop are ready on your Windows RDP.',
                'check_windows' => 'Test-Path "C:\Program Files\Google\Chrome\Application\chrome.exe"',
                'script_windows' => <<<'PS'
$ErrorActionPreference = "Continue"
Write-Output "==> Installing Google Chrome..."
$chrome = Join-Path $env:TEMP "chrome_installer.exe"
Invoke-WebRequest -Uri "https://dl.google.com/chrome/install/latest/chrome_installer.exe" -OutFile $chrome -UseBasicParsing
Start-Process -FilePath $chrome -ArgumentList "/silent","/install" -Wait
Remove-Item -Path $chrome -Force -ErrorAction SilentlyContinue
if (Get-Command winget -ErrorAction SilentlyContinue) {
  Write-Output "==> Installing TradingView Desktop via winget..."
  winget install --id TradingView.TradingViewDesktop --silent --accept-package-agreements --accept-source-agreements
} else {
  Write-Output "==> Chrome installed (winget unavailable for MSIX; use tradingview.com in Chrome)."
}
Write-Output "==> Done!"
PS,
            ],
            [
                'id' => 'python-algo-stack',
                'name' => 'Python Algo-Trading Stack',
                'category' => 'trading',
                'category_label' => 'Trading & Forex',
                'platforms' => ['linux', 'windows'],
                'description' => 'Installs Python 3, pip, pandas, numpy, ccxt, yfinance, requests, websocket-client, and MetaTrader5/TA libs.',
                'est_time' => '2–3 min',
                'fields' => [],
                'post_install' => 'Python algo-trading libraries (pandas, numpy, ccxt, yfinance, ta) are ready.',
                'check_linux' => 'python3 -c "import pandas, ccxt" 2>/dev/null',
                'check_windows' => 'python -c "import pandas, ccxt" 2>$null',
                'script_linux' => <<<'SH'
set -e
export DEBIAN_FRONTEND=noninteractive
if command -v apt-get >/dev/null 2>&1; then apt-get update -y && apt-get install -y python3 python3-pip python3-venv build-essential; else PM=$(command -v dnf || command -v yum); $PM install -y python3 python3-pip gcc; fi
pip3 install --break-system-packages --upgrade pip 2>/dev/null || pip3 install --upgrade pip
pip3 install --break-system-packages pandas numpy ccxt yfinance ta requests websocket-client python-dotenv 2>/dev/null || pip3 install pandas numpy ccxt yfinance ta requests websocket-client python-dotenv
echo "==> Python Algo-Trading Stack installed!"
SH,
                'script_windows' => <<<'PS'
$ErrorActionPreference = "Stop"
if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
  Write-Output "==> Installing Python 3.11..."
  $py = Join-Path $env:TEMP "python311.exe"
  Invoke-WebRequest -Uri "https://www.python.org/ftp/python/3.11.9/python-3.11.9-amd64.exe" -OutFile $py -UseBasicParsing
  Start-Process -FilePath $py -ArgumentList "/quiet","InstallAllUsers=1","PrependPath=1","Include_pip=1" -Wait
  Remove-Item -Path $py -Force -ErrorAction SilentlyContinue
  $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
}
Write-Output "==> Installing trading libraries (pandas, numpy, ccxt, yfinance, MetaTrader5, ta)..."
python -m pip install --upgrade pip
python -m pip install pandas numpy ccxt yfinance ta requests websocket-client MetaTrader5
Write-Output "==> Python Algo-Trading Stack ready!"
PS,
            ],

            /* ==================== HIGH-SPEED RDP & TUNING ==================== */
            [
                'id' => 'time-sync',
                'name' => 'Time Sync & Low-Latency Optimizer',
                'category' => 'rdp',
                'category_label' => 'Speed RDP & Tuning',
                'platforms' => ['linux', 'windows'],
                'description' => 'Enables accurate NTP time sync (Cloudflare / Google time servers), switches DNS to 1.1.1.1 / 8.8.8.8, and enables TCP BBR / low-latency tuning. Your timezone is not changed.',
                'est_time' => '30 sec',
                'fields' => [],
                'post_install' => 'Clock synchronized via NTP and low-latency TCP / DNS optimizations applied.',
                'check_linux' => 'sysctl -n net.ipv4.tcp_congestion_control 2>/dev/null | grep -qx bbr',
                'check_windows' => '(w32tm /query /configuration | Out-String) -match "time.cloudflare.com"',
                'script_linux' => <<<'SH'
set -e
echo "==> Enabling NTP time sync..."
timedatectl set-ntp true 2>/dev/null || true
echo "==> Enabling TCP BBR congestion control..."
grep -q "net.core.default_qdisc=fq" /etc/sysctl.conf || echo "net.core.default_qdisc=fq" >> /etc/sysctl.conf
grep -q "net.ipv4.tcp_congestion_control=bbr" /etc/sysctl.conf || echo "net.ipv4.tcp_congestion_control=bbr" >> /etc/sysctl.conf
sysctl -p || true
echo "==> Done! Current time: $(date)"
SH,
                'script_windows' => <<<'PS'
$ErrorActionPreference = "Continue"
net start w32time 2>$null
w32tm /config /manualpeerlist:"time.cloudflare.com,0x8 time.google.com,0x8" /syncfromflags:manual /reliable:yes /update
w32tm /resync /force
netsh int tcp set global autotuninglevel=normal
netsh int tcp set global rss=enabled
Get-NetAdapter | Where-Object { $_.Status -eq "Up" } | ForEach-Object {
  Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses ("1.1.1.1","8.8.8.8")
}
ipconfig /flushdns
Write-Output "==> Time Sync & Low-Latency Optimizer applied! Current time: $(Get-Date)"
PS,
            ],
            [
                'id' => 'rdp-essentials',
                'name' => 'Windows RDP Essentials (Chrome + 7-Zip + Notepad++ + VS Code)',
                'category' => 'rdp',
                'category_label' => 'Speed RDP & Tuning',
                'platforms' => ['windows'],
                'description' => 'Installs everyday Windows productivity tools silently: Google Chrome, 7-Zip, Notepad++, and VS Code.',
                'est_time' => '2–3 min',
                'fields' => [],
                'post_install' => 'Chrome, 7-Zip, Notepad++, and VS Code installed on your Windows RDP.',
                'check_windows' => 'Test-Path "C:\Program Files\7-Zip\7z.exe"',
                'script_windows' => <<<'PS'
$ErrorActionPreference = "Continue"
Write-Output "==> Installing Chrome..."
$c = Join-Path $env:TEMP "chrome.exe"
Invoke-WebRequest -Uri "https://dl.google.com/chrome/install/latest/chrome_installer.exe" -OutFile $c -UseBasicParsing
Start-Process -FilePath $c -ArgumentList "/silent","/install" -Wait
Remove-Item $c -Force -ErrorAction SilentlyContinue

Write-Output "==> Installing 7-Zip..."
$z = Join-Path $env:TEMP "7z.exe"
Invoke-WebRequest -Uri "https://www.7-zip.org/a/7z2408-x64.exe" -OutFile $z -UseBasicParsing
Start-Process -FilePath $z -ArgumentList "/S" -Wait
Remove-Item $z -Force -ErrorAction SilentlyContinue

Write-Output "==> Installing VS Code..."
$v = Join-Path $env:TEMP "vscode.exe"
Invoke-WebRequest -Uri "https://code.visualstudio.com/sha/download?build=stable&os=win32-x64" -OutFile $v -UseBasicParsing
Start-Process -FilePath $v -ArgumentList "/VERYSILENT","/NORESTART","/MERGETASKS=!runcode,addcontextmenufiles,addtopath" -Wait
Remove-Item $v -Force -ErrorAction SilentlyContinue

Write-Output "==> Windows RDP Essentials installed!"
PS,
            ],

            /* ==================== VPN, MONITORING & DATABASES ==================== */
            [
                'id' => 'wg-easy',
                'name' => 'WireGuard VPN (wg-easy Web UI)',
                'category' => 'vpn',
                'category_label' => 'VPN & Databases',
                'platforms' => ['linux'],
                'description' => 'Private high-speed WireGuard VPN server with QR code & config download web dashboard.',
                'est_time' => '1–2 min',
                'fields' => [
                    ['key' => 'WG_HOST', 'label' => 'Server Public IP / Domain', 'placeholder' => '1.2.3.4', 'required' => true],
                    ['key' => 'WG_PASS', 'label' => 'Web UI Password', 'type' => 'password', 'placeholder' => 'Strong password', 'required' => true],
                ],
                'post_install' => 'Open WireGuard Web UI at http://{{WG_HOST}}:51821 to create VPN client profiles & QR codes.',
                'check_linux' => 'docker ps --format "{{.Names}}" 2>/dev/null | grep -qx wg-easy',
                'script_linux' => <<<'SH'
set -e
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | bash
fi
systemctl enable --now docker
docker rm -f wg-easy >/dev/null 2>&1 || true
docker run -d --name=wg-easy \
  -e LANG=en \
  -e WG_HOST="${PARAM_WG_HOST}" \
  -e PASSWORD="${PARAM_WG_PASS}" \
  -v ~/.wg-easy:/etc/wireguard \
  -p 51820:51820/udp -p 51821:51821/tcp \
  --cap-add=NET_ADMIN --cap-add=SYS_MODULE \
  --sysctl="net.ipv4.conf.all.src_valid_mark=1" \
  --sysctl="net.ipv4.ip_forward=1" \
  --restart unless-stopped \
  ghcr.io/wg-easy/wg-easy:latest
echo "==> WireGuard Web UI ready at http://${PARAM_WG_HOST}:51821"
SH,
            ],
            [
                'id' => 'tailscale',
                'name' => 'Tailscale Mesh VPN',
                'category' => 'vpn',
                'category_label' => 'VPN & Databases',
                'platforms' => ['linux'],
                'description' => 'Zero-config encrypted private network connecting your VPS, home PC, and mobile devices securely.',
                'est_time' => '1 min',
                'fields' => [
                    ['key' => 'AUTH_KEY', 'label' => 'Auth Key (Optional)', 'placeholder' => 'tskey-auth-... (leave blank for login link)', 'required' => false],
                ],
                'post_install' => 'Tailscale installed. If no Auth Key was provided, run "tailscale up" in Display to authorize.',
                'check_linux' => 'command -v tailscale >/dev/null 2>&1',
                'script_linux' => <<<'SH'
set -e
curl -fsSL https://tailscale.com/install.sh | sh
if [ -n "${PARAM_AUTH_KEY:-}" ]; then
  tailscale up --authkey="${PARAM_AUTH_KEY}"
else
  echo "==> Tailscale installed! Run 'tailscale up' in Display to get your login URL."
fi
SH,
            ],
            [
                'id' => 'uptime-kuma',
                'name' => 'Uptime Kuma Monitor',
                'category' => 'vpn',
                'category_label' => 'VPN & Databases',
                'platforms' => ['linux'],
                'description' => 'Self-hosted status page & server uptime monitor with Discord, Telegram, and SMTP alerts.',
                'est_time' => '1 min',
                'fields' => [],
                'post_install' => 'Open Uptime Kuma at http://<SERVER-IP>:3001 to set up your monitoring dashboard.',
                'check_linux' => 'docker ps --format "{{.Names}}" 2>/dev/null | grep -qx uptime-kuma',
                'script_linux' => <<<'SH'
set -e
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | bash
fi
systemctl enable --now docker
docker volume create uptime-kuma
docker rm -f uptime-kuma >/dev/null 2>&1 || true
docker run -d --restart=always -p 3001:3001 -v uptime-kuma:/app/data --name uptime-kuma louislam/uptime-kuma:1
echo "==> Uptime Kuma live at http://$(hostname -I | awk '{print $1}'):3001"
SH,
            ],
            [
                'id' => 'mysql-redis',
                'name' => 'MariaDB + Redis Database Server',
                'category' => 'vpn',
                'category_label' => 'VPN & Databases',
                'platforms' => ['linux'],
                'description' => 'Installs MariaDB SQL server and Redis in-memory cache ready for web apps, bots, and panels.',
                'est_time' => '1 min',
                'fields' => [],
                'post_install' => 'MariaDB (3306) and Redis (6379) are running and enabled on boot.',
                'check_linux' => 'command -v redis-server >/dev/null 2>&1 && command -v mysql >/dev/null 2>&1',
                'script_linux' => <<<'SH'
set -e
export DEBIAN_FRONTEND=noninteractive
if command -v apt-get >/dev/null 2>&1; then apt-get update -y && apt-get install -y mariadb-server redis-server && systemctl enable --now mariadb redis-server; else PM=$(command -v dnf || command -v yum); $PM install -y mariadb-server redis && systemctl enable --now mariadb redis; fi
echo "==> MariaDB & Redis installed and running!"
SH,
            ],
        ];
    }

    public static function find(string $id): ?array
    {
        foreach (self::all() as $app) {
            if ($app['id'] === $id) {
                return $app;
            }
        }

        return null;
    }
}

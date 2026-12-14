import { CubeIcon } from '@heroicons/react/24/outline'
import { useState } from 'react'

interface Props {
    id: string
    name: string
    size?: number
}

// Verified official domains for crisp 64px real brand logos via Google Favicon + SimpleIcons fallback
const APP_DOMAINS: Record<string, { domain: string; color: string; short: string }> = {
    'pterodactyl-panel': { domain: 'pterodactyl.io', color: '#2563eb', short: 'PT' },
    'pterodactyl-wings': { domain: 'pterodactyl.io', color: '#3b82f6', short: 'WG' },
    'docker-portainer': { domain: 'portainer.io', color: '#13bef9', short: 'DK' },
    coolify: { domain: 'coolify.io', color: '#7c3aed', short: 'CL' },
    'nodejs-pm2': { domain: 'nodejs.org', color: '#5fa04e', short: 'JS' },
    aapanel: { domain: 'aapanel.com', color: '#20a53a', short: 'AA' },
    cyberpanel: { domain: 'cyberpanel.net', color: '#2b5ce7', short: 'CP' },
    hestiacp: { domain: 'hestiacp.com', color: '#a8225f', short: 'HC' },
    cloudpanel: { domain: 'cloudpanel.io', color: '#0070f3', short: 'C2' },
    'lemp-stack': { domain: 'nginx.org', color: '#009639', short: 'NG' },
    metatrader5: { domain: 'metatrader5.com', color: '#1d4ed8', short: 'MT5' },
    metatrader4: { domain: 'metatrader4.com', color: '#0284c7', short: 'MT4' },
    'tradingview-desktop': { domain: 'tradingview.com', color: '#2962ff', short: 'TV' },
    'python-algo-stack': { domain: 'python.org', color: '#3776ab', short: 'PY' },
    'time-sync': { domain: 'cloudflare.com', color: '#f38020', short: 'NTP' },
    'rdp-essentials': { domain: 'code.visualstudio.com', color: '#007acc', short: 'VS' },
    'wg-easy': { domain: 'wireguard.com', color: '#88171a', short: 'WG' },
    tailscale: { domain: 'tailscale.com', color: '#4c51bf', short: 'TS' },
    'uptime-kuma': { domain: 'uptime.kuma.pet', color: '#5cdd8b', short: 'UK' },
    'mysql-redis': { domain: 'mariadb.org', color: '#003545', short: 'DB' },
}

const PKG_DOMAINS: [RegExp, string][] = [
    [/nginx/, 'nginx.org'],
    [/apache|httpd/, 'apache.org'],
    [/^php|libphp/, 'php.net'],
    [/python|pip|pytest/, 'python.org'],
    [/node|npm|nvm/, 'nodejs.org'],
    [/docker|containerd/, 'docker.com'],
    [/podman/, 'podman.io'],
    [/^git$|^git-/, 'git-scm.com'],
    [/neovim|nvim/, 'neovim.io'],
    [/^vim/, 'vim.org'],
    [/^code$|vscode/, 'code.visualstudio.com'],
    [/redis/, 'redis.io'],
    [/mariadb/, 'mariadb.org'],
    [/mysql/, 'mysql.com'],
    [/postgres|psql/, 'postgresql.org'],
    [/mongo/, 'mongodb.com'],
    [/sqlite/, 'sqlite.org'],
    [/^go$|golang/, 'go.dev'],
    [/rust|cargo/, 'rust-lang.org'],
    [/openjdk|java|maven|gradle/, 'java.com'],
    [/firefox/, 'mozilla.org'],
    [/chrome/, 'google.com'],
    [/chromium/, 'chromium.org'],
    [/brave/, 'brave.com'],
    [/vlc/, 'videolan.org'],
    [/ffmpeg/, 'ffmpeg.org'],
    [/^curl|libcurl/, 'curl.se'],
    [/^htop/, 'htop.dev'],
    [/^tmux/, 'github.com'],
    [/^zsh/, 'zsh.org'],
    [/ansible/, 'ansible.com'],
    [/terraform/, 'terraform.io'],
    [/kubectl|kube|k3s/, 'kubernetes.io'],
    [/helm/, 'helm.sh'],
    [/caddy/, 'caddyserver.com'],
    [/haproxy/, 'haproxy.org'],
    [/grafana/, 'grafana.com'],
    [/prometheus/, 'prometheus.io'],
    [/jenkins/, 'jenkins.io'],
    [/gitlab/, 'gitlab.com'],
    [/certbot|letsencrypt/, 'eff.org'],
    [/wireguard/, 'wireguard.com'],
    [/openvpn/, 'openvpn.net'],
    [/tailscale/, 'tailscale.com'],
    [/spotify/, 'spotify.com'],
    [/discord/, 'discord.com'],
    [/slack/, 'slack.com'],
    [/telegram/, 'telegram.org'],
    [/blender/, 'blender.org'],
    [/gimp/, 'gimp.org'],
    [/obs-studio|^obs/, 'obsproject.com'],
    [/nextcloud/, 'nextcloud.com'],
    [/wordpress/, 'wordpress.org'],
    [/ruby/, 'ruby-lang.org'],
    [/perl/, 'perl.org'],
    [/lua/, 'lua.org'],
    [/cmake/, 'cmake.org'],
    [/openssh|^ssh/, 'openssh.com'],
    [/nmap/, 'nmap.org'],
    [/wireshark/, 'wireshark.org'],
    [/ubuntu|snapd|snapcraft/, 'ubuntu.com'],
    [/debian|dpkg|apt/, 'debian.org'],
    [/fedora|dnf|rpm/, 'fedoraproject.org'],
    [/redhat|rhel|centos/, 'redhat.com'],
]

function resolvePackageDomain(name: string, manager: 'apt' | 'dnf' | 'snap'): string {
    const lower = name.toLowerCase()
    for (const [re, domain] of PKG_DOMAINS) {
        if (re.test(lower)) return domain
    }
    if (manager === 'snap') return 'snapcraft.io'
    if (manager === 'dnf') return 'redhat.com'
    return 'debian.org'
}

export default function AppIcon({ id, name, size = 36 }: Props) {
    const [failed, setFailed] = useState(false)
    const meta = APP_DOMAINS[id] || {
        domain: 'linux.org',
        color: '#3485ff',
        short: name.slice(0, 2).toUpperCase(),
    }
    const src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(meta.domain)}&sz=64`

    return (
        <div
            style={{ width: size, height: size }}
            className='rounded-lg border border-accent-200 bg-accent-100 flex items-center justify-center shrink-0 overflow-hidden'
        >
            {!failed ? (
                <img
                    src={src}
                    alt={name}
                    width={Math.round(size * 0.65)}
                    height={Math.round(size * 0.65)}
                    loading='lazy'
                    onError={() => setFailed(true)}
                    className='object-contain rounded-sm'
                />
            ) : (
                <span
                    style={{ color: meta.color }}
                    className='text-[11px] font-bold font-mono'
                >
                    {meta.short}
                </span>
            )}
        </div>
    )
}

export function PackageIcon({
    name,
    manager,
}: {
    name: string
    manager: 'apt' | 'dnf' | 'snap'
}) {
    const [failed, setFailed] = useState(false)
    const domain = resolvePackageDomain(name, manager)
    const src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`

    return (
        <div className='h-8 w-8 rounded-md bg-accent-100 border border-accent-200 flex items-center justify-center shrink-0 overflow-hidden'>
            {!failed ? (
                <img
                    src={src}
                    alt={name}
                    width={20}
                    height={20}
                    loading='lazy'
                    onError={() => setFailed(true)}
                    className='object-contain rounded-sm'
                />
            ) : (
                <CubeIcon className='w-4 h-4 text-foreground' />
            )}
        </div>
    )
}

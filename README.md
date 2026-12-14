# Better ConvoyPanel

**Made by [VishalBytez](https://github.com/vishalbytez)**

A feature pack for **[Convoy Panel](https://convoypanel.com) v4.6.1** (Docker install) that adds admin tools,
customer self-service and reliability fixes.
It installs with one command, backs everything up first, and can be undone.

```bash
git clone https://github.com/vishalbytez/Better-ConvoyPanel.git
cd Better-ConvoyPanel
sudo bash install.sh
```

> **License, in short:** you can use it and modify it for yourself for free. You can also share it for free if you
> credit this repo. You **may not sell it** without written permission. Better ConvoyPanel is a modification of Convoy
> Panel, so it is also covered by the Convoy EULA, and you still need a valid Convoy licence (personal, non-profit
> or enterprise) to run Convoy. See [LICENSE.md](LICENSE.md) for the full terms.

---

## Table of contents

- [Features](#features)
  - [Admin features](#admin-features)
  - [Customer features](#customer-features)
  - [Email & notifications](#email--notifications)
  - [Security](#security)
  - [Fixes & reliability](#fixes--reliability)
- [Requirements](#requirements)
- [Installation](#installation)
- [Installer options](#installer-options)
- [Uninstall / restore](#uninstall--restore)
- [After installing](#after-installing)
- [Notes](#notes)
- [Credits](#credits)
- [License](#license)

---

## Features

### Admin features

| Feature | Description |
|---|---|
| **Branding / Settings** | Company name, logo (also used as the favicon and in emails) and website link |
| **Google reCAPTCHA** | Invisible v2 on login and forgot password. You can turn it on or off and use your own site and secret keys |
| **Hold Deployments** | A per-node toggle: new VMs wait as *Deployment Pending* until you turn it off. Reinstalls are never held |
| **Retry / Re-provision** | Retry VMs that failed to install, straight from the admin server page |
| **Audit Logs** | Records every admin, customer and system action, with a searchable log viewer |
| **Mail / SMTP Settings** | SMTP setup with provider presets and a **send test email** button |
| **Email Logs** | Every email the panel sends, with its status |
| **Email Templates** | Edit the subject and body of every notification email, with variables |
| **Tasks & Queue Monitor** | See running and failed background jobs |
| **User Impersonation** | Log in as any user to troubleshoot, with a visible banner and a one-click return |
| **User Invites** | Invite users by email. They set their own password from the invite link |
| **Richer Overview** | A more detailed admin dashboard, server list and node overview |

### Customer features

| Feature | Description |
|---|---|
| **File Manager** | Works inside the VM through the QEMU guest agent: browse, edit in a code editor with syntax highlighting, upload, download and zip |
| **One-Click Apps** | Installs common software on the VM in one click (full list below) |
| **Firewall** | Manage the VM's network firewall rules |
| **Schedules** | Automated power actions, backups and commands, with auto-cleanup and failure emails |
| **Subusers** | Share a server with other users and set fine-grained permissions (see below) |
| **Activity Log** | Shows everything that happened on the server and who did it |
| **SSH Keys** | Generate new key pairs and manage installed keys |
| **Display** | A built-in VNC client (quality presets, auto-resize, clipboard) and a serial terminal, plus the classic noVNC and xterm.js consoles |
| **Forgot / Reset Password** | Self-service password reset, with rate limiting |

#### One-click apps catalog

| Category | Apps |
|---|---|
| **Hosting panels & web** | aaPanel, CyberPanel (OpenLiteSpeed), HestiaCP, CloudPanel v2, LEMP stack (Nginx + PHP 8.2 + MariaDB + SSL) |
| **Game servers** | Pterodactyl Panel, Pterodactyl Wings (node daemon) |
| **DevOps** | Docker + Portainer CE, Coolify (self-hosted PaaS), Node.js 20 LTS + PM2, MariaDB + Redis, Uptime Kuma |
| **Trading** | MetaTrader 5, MetaTrader 4, TradingView Desktop + Chrome, Python algo-trading stack |
| **Speed RDP & tuning** | Windows RDP Essentials (Chrome, 7-Zip, Notepad++, VS Code), Time Sync & Low-Latency Optimizer |
| **VPN** | WireGuard (wg-easy web UI), Tailscale mesh VPN |

#### Subuser permissions

Each subuser can be granted any combination of:

- **Power:** start, restart, stop
- **Files:** read, write, delete
- **Apps:** view, install
- **Backups:** view, create, restore, delete
- **Schedules:** view, manage
- **Network:** view, manage
- **Hardware:** view, manage
- **Security:** change password
- **Settings:** rename, reinstall
- **Activity:** view

### Email & notifications

Built-in, editable templates for:

- Login alert, password reset, account created and account password changed
- Server created, reinstalled, suspended, unsuspended, deleted and shared
- Server password changed, SSH key added and SSH key removed
- Backup restore started
- Subuser invite
- Schedule failed

Emails use your branding (logo, company name and link) and are sent through the queue, with every send logged.

### Security

- Invisible reCAPTCHA v2 on login and forgot password
- Rate-limited password resets that give the same response whether or not the account exists, so they don't reveal which emails are registered
- A full audit trail of admin, customer and system actions
- Subuser permissions are checked on the server side for every request, not just hidden in the UI

### Fixes & reliability

- Server builds use longer timeouts and retry safely, so you no longer get false *install failed* errors
- Open browser tabs recover automatically after a frontend rebuild
- Database migrations are **additive only**: they add new tables and columns and never drop or change stock data

---

## Requirements

- Convoy **v4.6.1**, installed with Docker Compose (the `php`, `workers` and `database` services must be running)
- Root access
- Internet access (the installer pulls the `node:20-alpine` image to build the frontend)
- Recommended: **Coterm** for the Display and console features, and the **QEMU guest agent** inside VMs for the
  File Manager and One-Click Apps

## Installation

```bash
git clone https://github.com/vishalbytez/Better-ConvoyPanel.git
cd Better-ConvoyPanel
sudo bash install.sh
```

What the installer does:

1. Checks the panel version and that the containers are running.
2. Backs up every file it will change, plus a database dump, to `../convoy-extended-backups/` (next to your panel folder).
3. Copies the files from `files/` into the panel.
4. Runs the migrations (additive only).
5. Rebuilds the frontend.
6. Clears caches and restarts the queue workers.

## Installer options

| Command | What it does |
|---|---|
| `sudo bash install.sh` | Install into `/var/www/convoy` |
| `sudo bash install.sh --dir /path/to/convoy` | Install into a different folder |
| `sudo bash install.sh --restore <backup.tar.gz>` | Undo: restore the original files |
| `sudo bash install.sh --force` | Install on a version other than 4.6.1 (untested) |
| `sudo bash install.sh --skip-db-backup` | Skip the database dump |
| `sudo bash install.sh --help` | Show the help text |

## Uninstall / restore

```bash
sudo bash install.sh --restore /var/www/convoy-extended-backups/files-YYYYMMDD-HHMMSS.tar.gz
```

This puts the original files back and rebuilds the frontend. The new database tables are left in place because stock
Convoy ignores them. To roll back the database as well, import the matching `database-*.sql` dump.

## After installing

1. **Admin → Settings:** set your company name, logo and (optionally) reCAPTCHA keys.
2. **Admin → Mail / SMTP:** configure outgoing email and send a test email.
3. **Admin → Email Templates:** customise the notification emails.
4. Hard-refresh the panel in your browser (`Ctrl+Shift+R`).

## Notes

- reCAPTCHA ships **disabled** and set up with Google's public test keys. Before you enable it, create your own *v2 Invisible* keys at
  https://www.google.com/recaptcha/admin.
- Always keep a backup before you update Convoy itself. A Convoy update may overwrite these files, so re-run the
  installer afterwards if the new version is supported.
- This project is not affiliated with or endorsed by Performave or the Convoy Panel team.

## Credits

- **Better ConvoyPanel** was created and is maintained by **[VishalBytez](https://github.com/vishalbytez)**.
- **[Convoy Panel](https://convoypanel.com)** is the panel this project extends, made by Performave.

If you share, fork or build on this project, please keep this credit and link back to
https://github.com/vishalbytez/Better-ConvoyPanel. Section A.1 of [LICENSE.md](LICENSE.md) requires it.

## License

- ✅ Use it for yourself, including on a panel you run for your own hosting business (with a valid Convoy licence)
- ✅ Modify it to fit your needs
- ✅ Share it **for free**, keeping the license and crediting this repo
- ❌ **Selling** it, or any modified version of it, without written permission
- ❌ Removing the credits or claiming it as your own

Better ConvoyPanel is a modification of Convoy Panel and is also covered by the **Convoy EULA**. See
[LICENSE.md](LICENSE.md) for the full terms. To ask for permission for commercial redistribution, open an issue.

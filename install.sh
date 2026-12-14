#!/usr/bin/env bash
#
# Convoy Extended - one-command installer
# Adds extra features on top of a stock Convoy Panel v4.6.1 (Docker install).
# Better ConvoyPanel by VishalBytez - https://github.com/vishalbytez/Better-ConvoyPanel
#
#   sudo bash install.sh                      # install into /var/www/convoy
#   sudo bash install.sh --dir /path/to/panel # custom panel folder
#   sudo bash install.sh --restore <backup>   # undo (restore files from a backup)
#   sudo bash install.sh --force              # skip the version check
#
set -Eeuo pipefail

SUPPORTED_VERSION="4.6.1"
PANEL_DIR="/var/www/convoy"
FORCE=0
RESTORE=""
SKIP_DB_BACKUP=0
NODE_IMAGE="node:20-alpine"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FILES_DIR="$SCRIPT_DIR/files"

c_blue=$'\e[34m'; c_green=$'\e[32m'; c_yellow=$'\e[33m'; c_red=$'\e[31m'; c_off=$'\e[0m'
step() { echo "${c_blue}==>${c_off} $*"; }
ok()   { echo "${c_green}✓${c_off} $*"; }
warn() { echo "${c_yellow}!${c_off} $*"; }
die()  { echo "${c_red}✗ $*${c_off}" >&2; exit 1; }
trap 'die "Failed at line $LINENO. Your backup (if created) is listed above."' ERR

while [[ $# -gt 0 ]]; do
    case "$1" in
        --dir) PANEL_DIR="${2:?--dir needs a path}"; shift 2 ;;
        --force) FORCE=1; shift ;;
        --restore) RESTORE="${2:?--restore needs a backup file}"; shift 2 ;;
        --skip-db-backup) SKIP_DB_BACKUP=1; shift ;;
        -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
        *) die "Unknown option: $1" ;;
    esac
done

[[ $EUID -eq 0 ]] || die "Run as root (sudo bash install.sh)."
[[ -f "$PANEL_DIR/artisan" && -f "$PANEL_DIR/docker-compose.yml" ]] || die "No Convoy panel found in $PANEL_DIR (use --dir)."
command -v docker >/dev/null || die "Docker is required."

if docker compose version >/dev/null 2>&1; then DC=(docker compose);
elif command -v docker-compose >/dev/null; then DC=(docker-compose);
else die "Docker Compose is required."; fi

cd "$PANEL_DIR"
dc() { "${DC[@]}" "$@"; }
artisan() { dc exec -T php php artisan "$@"; }

ensure_running() {
    dc ps --status running --services 2>/dev/null | grep -qx php || die "The 'php' container is not running. Start the panel first: cd $PANEL_DIR && ${DC[*]} up -d"
}

build_frontend() {
    step "Building the frontend (this can take several minutes)..."
    docker run --rm -v "$PANEL_DIR":/app -w /app "$NODE_IMAGE" \
        sh -c "npm install --no-audit --no-fund --loglevel=error && npm run build" \
        | grep -E "built in|error|ERR" || true
    ls public/build/manifest.json >/dev/null 2>&1 || die "Frontend build failed."
    ok "Frontend built"
}

finish_up() {
    step "Clearing caches and restarting queue workers..."
    artisan optimize:clear >/dev/null
    dc exec -T workers sh -c "cd /var/www && php artisan horizon:terminate" >/dev/null 2>&1 || warn "Could not restart Horizon; restart the 'workers' container manually."
    ok "Caches cleared, workers restarted"
}

# ---------------------------------------------------------------- restore
if [[ -n "$RESTORE" ]]; then
    [[ -f "$RESTORE" ]] || die "Backup not found: $RESTORE"
    ensure_running
    step "Restoring files from $RESTORE ..."
    tmp="$(mktemp -d)"; tar xzf "$RESTORE" -C "$tmp"
    if [[ -f "$tmp/added-files.txt" ]]; then
        while IFS= read -r f; do [[ -n "$f" ]] && rm -f -- "$PANEL_DIR/$f"; done < "$tmp/added-files.txt"
    fi
    [[ -d "$tmp/files" ]] && cp -a "$tmp/files/." "$PANEL_DIR/"
    rm -rf "$tmp"
    ok "Files restored"
    warn "Database tables added by Convoy Extended were left in place (they are unused by stock Convoy)."
    warn "To restore the database too, import the .sql file saved next to the backup."
    build_frontend
    finish_up
    ok "Restore complete."
    exit 0
fi

# ---------------------------------------------------------------- install
[[ -d "$FILES_DIR" ]] || die "Missing $FILES_DIR - run this script from the convoy-extended folder."
ensure_running

version="$(grep -oE "'version' => '[^']+'" config/app.php | grep -oE "[0-9][^']*" || true)"
if [[ "$version" != "$SUPPORTED_VERSION" ]]; then
    [[ $FORCE -eq 1 ]] || die "Panel version is '$version' but this package targets v$SUPPORTED_VERSION. Use --force to install anyway (not recommended)."
    warn "Version $version != $SUPPORTED_VERSION, continuing because of --force"
fi
ok "Convoy v$version found in $PANEL_DIR"

ts="$(date +%Y%m%d-%H%M%S)"
backup_dir="$(dirname "$PANEL_DIR")/convoy-extended-backups"
mkdir -p "$backup_dir"
backup="$backup_dir/files-$ts.tar.gz"

step "Backing up files that will change..."
tmp="$(mktemp -d)"; mkdir -p "$tmp/files"; : > "$tmp/added-files.txt"
( cd "$FILES_DIR" && find . -type f | sed 's#^\./##' ) | while IFS= read -r f; do
    if [[ -e "$PANEL_DIR/$f" ]]; then
        mkdir -p "$tmp/files/$(dirname "$f")"; cp -a "$PANEL_DIR/$f" "$tmp/files/$f"
    else
        echo "$f" >> "$tmp/added-files.txt"
    fi
done
tar czf "$backup" -C "$tmp" . ; rm -rf "$tmp"
ok "File backup: $backup"

if [[ $SKIP_DB_BACKUP -eq 0 ]]; then
    step "Backing up the database..."
    envval() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"; }
    db_name="$(envval DB_DATABASE)"; db_user="$(envval DB_USERNAME)"; db_pass="$(envval DB_PASSWORD)"
    if dc exec -T -e MYSQL_PWD="$db_pass" database mysqldump --single-transaction -u "$db_user" "$db_name" > "$backup_dir/database-$ts.sql" 2>/dev/null; then
        ok "Database backup: $backup_dir/database-$ts.sql"
    else
        rm -f "$backup_dir/database-$ts.sql"
        warn "Database backup failed (continuing). Re-run with a manual dump if you need one."
    fi
fi

step "Copying Convoy Extended files..."
owner="$(stat -c '%u:%g' artisan)"
cp -r --no-preserve=ownership "$FILES_DIR/." "$PANEL_DIR/"
( cd "$FILES_DIR" && find . -type f -print0 ) | (cd "$PANEL_DIR" && xargs -0 chown "$owner")
mkdir -p public/branding
dc exec -T php sh -c "chown -R www-data:www-data /var/www/public/branding /var/www/storage/app 2>/dev/null || true"
ok "Files installed"

step "Running database migrations..."
artisan migrate --force
ok "Database migrated"

build_frontend
finish_up

cat <<EOF

${c_green}Convoy Extended installed.${c_off}
  Better ConvoyPanel by VishalBytez - https://github.com/vishalbytez/Better-ConvoyPanel

  Next steps
  • Admin → Settings : set your company name, logo and (optionally) reCAPTCHA keys
  • Admin → Mail / SMTP : configure outgoing email
  • Hard-refresh the panel in your browser (Ctrl+Shift+R)

  Undo:  sudo bash $SCRIPT_DIR/install.sh --dir $PANEL_DIR --restore $backup
EOF

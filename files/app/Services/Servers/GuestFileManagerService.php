<?php

namespace Convoy\Services\Servers;

use Convoy\Exceptions\Repository\Proxmox\ProxmoxConnectionException;
use Convoy\Models\Server;
use Convoy\Repositories\Proxmox\Server\ProxmoxGuestAgentRepository;
use Illuminate\Support\Facades\Cache;
use RuntimeException;
use Throwable;

class GuestFileManagerService
{
    public const MAX_EDIT_BYTES = 1572864;
    public const MAX_UPLOAD_BYTES = 10737418240; // 10 GB
    public const MAX_DOWNLOAD_BYTES = 10737418240; // 10 GB streamed in chunks
    private const READ_CHUNK_BYTES = 393216;
    private const WRITE_CHUNK_B64 = 32768;

    public function __construct(
        private ProxmoxGuestAgentRepository $guestAgent,
    ) {
    }

    /**
     * Detect guest OS metadata and whether QEMU Guest Agent is reachable.
     */
    public function getOsInfo(Server $server, bool $fresh = false): array
    {
        $cacheKey = "convoy:server:{$server->id}:os_info:v2";
        if (!$fresh && ($cached = Cache::get($cacheKey))) {
            return $cached;
        }

        $result = $this->computeOsInfo($server);
        Cache::put($cacheKey, $result, $result['guest_agent_running'] ? 120 : 15);

        return $result;
    }

    private function computeOsInfo(Server $server): array
    {
        $server->loadMissing(['node']);

        $hasSerialPort = false;
        $vmOstype = '';
        try {
            $cfg = $this->guestAgent->setServer($server)->getVmConfig();
            $hasSerialPort = !empty($cfg['serial0']);
            $vmOstype = strtolower((string) ($cfg['ostype'] ?? ''));
        } catch (Throwable) {
        }

        $isWinByConfig = str_starts_with($vmOstype, 'w');

        try {
            $os = $this->guestAgent->setServer($server)->guestAgentOs();
            $result = is_array($os['result'] ?? null) ? $os['result'] : (is_array($os) ? $os : []);
            $osId = strtolower((string) ($result['id'] ?? ''));
            $isWindows = $osId === 'mswindows' || str_contains(strtolower((string) ($result['name'] ?? '')), 'windows');

            $serialActive = false;
            $hasDesktop = $isWindows;

            if (!$isWindows && $hasSerialPort) {
                try {
                    $probe = $this->guestAgent->setServer($server)->execWait([
                        '/bin/sh',
                        '-c',
                        's=0; d=0; '
                        . 'if systemctl is-active --quiet serial-getty@ttyS0 2>/dev/null || pgrep -f "[a]getty.*ttyS0" >/dev/null 2>&1; then s=1; fi; '
                        . 'if pgrep -x "Xorg|Xwayland|lightdm|gdm|gdm3|sddm|xfce4-session|gnome-session|plasmashell|lxsession" >/dev/null 2>&1; then d=1; fi; '
                        . 'echo "${s}|${d}"',
                    ], null, 4000);
                    $parts = explode('|', trim($probe['stdout']));
                    $serialActive = ($parts[0] ?? '0') === '1';
                    $hasDesktop = ($parts[1] ?? '0') === '1';
                } catch (Throwable) {
                }
            }

            // Use terminal by default ONLY when Linux has active serial ttyS0 and no GUI desktop
            $defaultDisplay = (!$isWindows && $hasSerialPort && $serialActive && !$hasDesktop)
                ? 'xtermjs'
                : 'novnc';

            return [
                'guest_agent_running' => true,
                'platform' => $isWindows ? 'windows' : 'linux',
                'os_id' => $osId !== '' ? $osId : ($isWindows ? 'mswindows' : 'linux'),
                'name' => (string) ($result['pretty-name'] ?? $result['name'] ?? ($isWindows ? 'Windows' : 'Linux')),
                'version' => (string) ($result['version-id'] ?? $result['version'] ?? ''),
                'machine' => (string) ($result['machine'] ?? ''),
                'serial_available' => !$isWindows && $hasSerialPort,
                'serial_active' => $serialActive,
                'has_desktop' => $hasDesktop,
                'default_display' => $defaultDisplay,
                'default_path' => $isWindows ? 'C:\\' : '/',
                'error' => null,
            ];
        } catch (ProxmoxConnectionException $e) {
            $hint = strtolower(trim(implode(' ', array_filter([
                $server->name,
                $server->hostname,
            ]))));
            $fallbackWin = $isWinByConfig || str_contains($hint, 'win') || str_contains($hint, 'rdp');

            return [
                'guest_agent_running' => false,
                'platform' => $fallbackWin ? 'windows' : 'linux',
                'os_id' => $fallbackWin ? 'mswindows' : 'linux',
                'name' => $fallbackWin ? 'Windows (Guest Agent offline)' : 'Linux VPS (Guest Agent offline)',
                'version' => '',
                'machine' => '',
                'serial_available' => !$fallbackWin && $hasSerialPort,
                'serial_active' => false,
                'has_desktop' => $fallbackWin,
                // Without active guest agent, Graphical Display works during boot/login/desktop without hanging on serial0
                'default_display' => 'novnc',
                'default_path' => $fallbackWin ? 'C:\\' : '/',
                'error' => $this->friendlyAgentError($e),
            ];
        }
    }

    /**
     * Determine guest platform strictly via live Guest Agent.
     */
    public function requirePlatform(Server $server): string
    {
        $info = $this->getOsInfo($server);
        if (!$info['guest_agent_running']) {
            throw new RuntimeException($info['error'] ?: 'QEMU Guest Agent is not running inside this VM.');
        }

        return $info['platform'];
    }

    public function listDirectory(Server $server, ?string $rawPath): array
    {
        $platform = $this->requirePlatform($server);

        if ($platform === 'windows') {
            return $this->listWindowsDirectory($server, $rawPath ?? '/');
        }

        return $this->listLinuxDirectory($server, $rawPath ?: '/');
    }

    public function readFile(Server $server, string $rawPath): array
    {
        $platform = $this->requirePlatform($server);
        $path = $platform === 'windows' ? $this->normalizeWindowsPath($rawPath) : $this->normalizeLinuxPath($rawPath);

        if ($path === '' || ($platform === 'windows' && $path === '/')) {
            throw new RuntimeException('Cannot open a drive root as a file.');
        }

        $meta = $platform === 'windows'
            ? $this->statWindowsPath($server, $path)
            : $this->statLinuxPath($server, $path);

        if (!$meta['exists']) {
            throw new RuntimeException('File does not exist.');
        }
        if ($meta['is_dir']) {
            throw new RuntimeException('Target path is a directory.');
        }

        $size = (int) $meta['size'];
        if ($size > self::MAX_EDIT_BYTES) {
            return [
                'path' => $path,
                'name' => $this->basenameFor($path, $platform),
                'platform' => $platform,
                'size' => $size,
                'is_binary' => false,
                'too_large' => true,
                'content' => null,
            ];
        }

        $bytes = $size === 0 ? '' : $this->readBytesChunked($server, $platform, $path, $size);
        $isBinary = str_contains($bytes, "\0") || !mb_check_encoding($bytes, 'UTF-8');

        return [
            'path' => $path,
            'name' => $this->basenameFor($path, $platform),
            'platform' => $platform,
            'size' => strlen($bytes),
            'is_binary' => $isBinary,
            'too_large' => false,
            'content' => $isBinary ? null : $bytes,
        ];
    }

    public function readBinaryForDownload(Server $server, string $rawPath): array
    {
        $platform = $this->requirePlatform($server);
        $path = $platform === 'windows' ? $this->normalizeWindowsPath($rawPath) : $this->normalizeLinuxPath($rawPath);

        $meta = $platform === 'windows'
            ? $this->statWindowsPath($server, $path)
            : $this->statLinuxPath($server, $path);

        if (!$meta['exists'] || $meta['is_dir']) {
            throw new RuntimeException('Target file does not exist or is a directory.');
        }

        $size = (int) $meta['size'];
        if ($size > self::MAX_DOWNLOAD_BYTES) {
            throw new RuntimeException('File exceeds 25 MB browser transfer limit.');
        }

        $bytes = $size === 0 ? '' : $this->readBytesChunked($server, $platform, $path, $size);

        return [
            'name' => $this->basenameFor($path, $platform),
            'size' => strlen($bytes),
            'bytes' => $bytes,
        ];
    }

    public function writeFile(Server $server, string $rawPath, string $rawBytes): void
    {
        $platform = $this->requirePlatform($server);
        $path = $platform === 'windows' ? $this->normalizeWindowsPath($rawPath) : $this->normalizeLinuxPath($rawPath);

        if ($path === '' || ($platform === 'windows' && $path === '/')) {
            throw new RuntimeException('Invalid file path.');
        }

        $b64 = base64_encode($rawBytes);

        if ($platform === 'windows') {
            $this->writeWindowsFileB64($server, $path, $b64);
        } else {
            $this->writeLinuxFileB64($server, $path, $b64);
        }
    }

    public function createEntry(Server $server, string $rawPath, string $type): array
    {
        $platform = $this->requirePlatform($server);
        $path = $platform === 'windows' ? $this->normalizeWindowsPath($rawPath) : $this->normalizeLinuxPath($rawPath);

        if ($path === '' || $path === '/') {
            throw new RuntimeException('Invalid path.');
        }

        if ($platform === 'windows') {
            $itemType = $type === 'directory' ? 'Directory' : 'File';
            $script = '$p = ' . $this->psQuote($path) . ";\n"
                . '$parent = Split-Path -Parent $p;' . "\n"
                . 'if ($parent -and -not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }' . "\n"
                . 'if (Test-Path -LiteralPath $p) { Write-Error "Already exists"; exit 1 }' . "\n"
                . 'New-Item -ItemType ' . $itemType . ' -Path $p -Force | Out-Null' . "\n";
            $this->runPs($server, $script);
        } else {
            if ($type === 'directory') {
                $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', 'mkdir -p -- "$1"', 'sh', $path]);
            } else {
                $script = 'if [ -e "$1" ]; then echo "Already exists" >&2; exit 1; fi; mkdir -p -- "$(dirname -- "$1")" && : > "$1"';
                $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $script, 'sh', $path]);
            }
            if ($res['exitcode'] !== 0) {
                throw new RuntimeException(trim($res['stderr'] ?: 'Failed to create entry.'));
            }
        }

        return ['path' => $path];
    }

    public function renameEntry(Server $server, string $fromRaw, string $toRaw): array
    {
        $platform = $this->requirePlatform($server);
        $from = $platform === 'windows' ? $this->normalizeWindowsPath($fromRaw) : $this->normalizeLinuxPath($fromRaw);
        $to = $platform === 'windows' ? $this->normalizeWindowsPath($toRaw) : $this->normalizeLinuxPath($toRaw);

        if ($from === '/' || $to === '/' || $from === '' || $to === '') {
            throw new RuntimeException('Invalid source or destination path.');
        }

        if ($platform === 'windows') {
            $script = '$src = ' . $this->psQuote($from) . ";\n"
                . '$dst = ' . $this->psQuote($to) . ";\n"
                . 'if (-not (Test-Path -LiteralPath $src)) { Write-Error "Source not found"; exit 1 }' . "\n"
                . 'if (Test-Path -LiteralPath $dst) { Write-Error "Destination already exists"; exit 1 }' . "\n"
                . 'Move-Item -LiteralPath $src -Destination $dst -Force' . "\n";
            $this->runPs($server, $script);
        } else {
            $script = 'if [ ! -e "$1" ] && [ ! -L "$1" ]; then echo "Source not found" >&2; exit 1; fi; '
                . 'if [ -e "$2" ] || [ -L "$2" ]; then echo "Destination already exists" >&2; exit 1; fi; '
                . 'mv -- "$1" "$2"';
            $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $script, 'sh', $from, $to]);
            if ($res['exitcode'] !== 0) {
                throw new RuntimeException(trim($res['stderr'] ?: 'Rename failed.'));
            }
        }

        return ['from' => $from, 'to' => $to];
    }

    public function deleteEntries(Server $server, array $rawPaths): void
    {
        $platform = $this->requirePlatform($server);
        $clean = [];

        foreach ($rawPaths as $raw) {
            $p = $platform === 'windows'
                ? $this->normalizeWindowsPath((string) $raw)
                : $this->normalizeLinuxPath((string) $raw);

            if ($p === '' || $p === '/' || ($platform === 'windows' && preg_match('/^[A-Za-z]:\\\\?$/', $p))) {
                throw new RuntimeException("Refusing to delete protected root path: {$p}");
            }
            $clean[] = $p;
        }

        if (empty($clean)) {
            return;
        }

        if ($platform === 'windows') {
            $lines = array_map(fn ($p) => 'Remove-Item -LiteralPath ' . $this->psQuote($p) . ' -Recurse -Force', $clean);
            $this->runPs($server, implode("\n", $lines));
        } else {
            $res = $this->guestAgent->setServer($server)->execWait(array_merge(['rm', '-rf', '--'], $clean));
            if ($res['exitcode'] !== 0) {
                throw new RuntimeException(trim($res['stderr'] ?: 'Delete failed.'));
            }
        }
    }

    private function listLinuxDirectory(Server $server, string $rawPath): array
    {
        $path = $this->normalizeLinuxPath($rawPath);

        $py = <<<'PY'
import json, os, stat, sys
from datetime import datetime, timezone

target = sys.argv[1]
if not os.path.exists(target):
    sys.stderr.write("Directory does not exist\n")
    sys.exit(2)
if not os.path.isdir(target):
    sys.stderr.write("Path is not a directory\n")
    sys.exit(3)

entries = []
with os.scandir(target) as it:
    for e in it:
        try:
            lst = os.lstat(e.path)
            is_link = stat.S_ISLNK(lst.st_mode)
            is_dir = e.is_dir(follow_symlinks=True)
            link_target = os.readlink(e.path) if is_link else None
            size = 0 if is_dir else (os.stat(e.path).st_size if (is_link and os.path.exists(e.path)) else lst.st_size)
            mtime = datetime.fromtimestamp(lst.st_mtime, tz=timezone.utc).isoformat()
            entries.append({
                "name": e.name,
                "path": os.path.normpath(os.path.join(target, e.name)),
                "is_dir": is_dir,
                "is_symlink": is_link,
                "symlink_target": link_target,
                "size": size,
                "modified": mtime,
                "permissions": stat.filemode(lst.st_mode),
            })
        except OSError:
            entries.append({
                "name": e.name,
                "path": os.path.normpath(os.path.join(target, e.name)),
                "is_dir": False,
                "is_symlink": False,
                "symlink_target": None,
                "size": 0,
                "modified": None,
                "permissions": "----------",
            })

entries.sort(key=lambda x: (not x["is_dir"], x["name"].lower()))
print(json.dumps(entries))
PY;

        $sh = 'if command -v python3 >/dev/null 2>&1; then python3 - "$1" << "PYEOF"' . "\n"
            . $py . "\nPYEOF\n"
            . 'else '
            . 'if [ ! -d "$1" ]; then echo "Directory does not exist" >&2; exit 2; fi; '
            . 'cd "$1" || exit 2; '
            . 'for f in .* *; do '
            . '[ "$f" = "." ] || [ "$f" = ".." ] && continue; '
            . '[ -e "$f" ] || [ -L "$f" ] || continue; '
            . 't="file"; [ -d "$f" ] && t="dir"; '
            . 'l="0"; tgt=""; if [ -L "$f" ]; then l="1"; tgt=$(readlink "$f" 2>/dev/null || true); fi; '
            . 'sz=$(stat -c "%s" "$f" 2>/dev/null || echo 0); '
            . 'mt=$(stat -c "%Y" "$f" 2>/dev/null || echo 0); '
            . 'md=$(stat -c "%A" "$f" 2>/dev/null || echo "----------"); '
            . 'printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\n" "$t" "$l" "$sz" "$mt" "$md" "$f" "$tgt"; '
            . 'done; fi';

        $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $sh, 'sh', $path]);
        if ($res['exitcode'] !== 0) {
            throw new RuntimeException(trim($res['stderr'] ?: 'Failed to list directory.'));
        }

        $out = trim($res['stdout']);
        $entries = [];

        if ($out !== '' && str_starts_with($out, '[')) {
            $decoded = json_decode($out, true);
            $entries = is_array($decoded) ? $decoded : [];
        } elseif ($out !== '') {
            foreach (explode("\n", $out) as $line) {
                $parts = explode("\t", $line, 7);
                if (count($parts) < 6) {
                    continue;
                }
                [$type, $isLink, $sz, $mt, $md, $name] = $parts;
                $tgt = $parts[6] ?? '';
                $entries[] = [
                    'name' => $name,
                    'path' => ($path === '/' ? '/' : $path . '/') . $name,
                    'is_dir' => $type === 'dir',
                    'is_symlink' => $isLink === '1',
                    'symlink_target' => $tgt !== '' ? $tgt : null,
                    'size' => (int) $sz,
                    'modified' => ((int) $mt) > 0 ? gmdate('c', (int) $mt) : null,
                    'permissions' => $md,
                ];
            }
            usort($entries, fn ($a, $b) => ($a['is_dir'] === $b['is_dir'])
                ? strcasecmp($a['name'], $b['name'])
                : ($a['is_dir'] ? -1 : 1));
        }

        return [
            'platform' => 'linux',
            'path' => $path,
            'parent' => $path === '/' ? null : $this->dirnameLinux($path),
            'entries' => $entries,
        ];
    }

    private function statLinuxPath(Server $server, string $path): array
    {
        $sh = 'if [ ! -e "$1" ] && [ ! -L "$1" ]; then echo "MISSING"; exit 0; fi; '
            . 'if [ -d "$1" ]; then echo "DIR|0"; exit 0; fi; '
            . 'sz=$(wc -c < "$1" 2>/dev/null || stat -L -c "%s" "$1" 2>/dev/null || echo 0); '
            . 'echo "FILE|$sz"';

        $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $sh, 'sh', $path]);
        $line = trim($res['stdout']);
        if ($line === 'MISSING' || $line === '') {
            return ['exists' => false, 'is_dir' => false, 'size' => 0];
        }
        if (str_starts_with($line, 'DIR')) {
            return ['exists' => true, 'is_dir' => true, 'size' => 0];
        }
        [, $sz] = array_pad(explode('|', $line, 2), 2, '0');

        return ['exists' => true, 'is_dir' => false, 'size' => (int) trim($sz)];
    }

    private function writeLinuxFileB64(Server $server, string $path, string $b64): void
    {
        $tmpB64 = '/tmp/.convoy_upload_' . bin2hex(random_bytes(8)) . '.b64';

        $initScript = 'mkdir -p -- "$(dirname -- "$1")" && : > "$2"';
        $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $initScript, 'sh', $path, $tmpB64]);
        if ($res['exitcode'] !== 0) {
            throw new RuntimeException(trim($res['stderr'] ?: 'Unable to prepare destination file.'));
        }

        try {
            $len = strlen($b64);
            for ($offset = 0; $offset < $len; $offset += self::WRITE_CHUNK_B64) {
                $chunk = substr($b64, $offset, self::WRITE_CHUNK_B64);
                $appendRes = $this->guestAgent->setServer($server)->execWait(
                    ['/bin/sh', '-c', 'cat >> "$1"', 'sh', $tmpB64],
                    $chunk,
                );
                if ($appendRes['exitcode'] !== 0) {
                    throw new RuntimeException(trim($appendRes['stderr'] ?: 'Failed writing upload chunk.'));
                }
            }

            $finalize = 'tmp="${1}.convoy_tmp_$$"; '
                . 'if [ -s "$2" ]; then base64 -d "$2" > "$tmp" || { rm -f "$tmp" "$2"; exit 1; }; else : > "$tmp"; fi; '
                . 'if [ -e "$1" ]; then chmod --reference="$1" "$tmp" 2>/dev/null || true; fi; '
                . 'mv -f "$tmp" "$1" && rm -f "$2"';

            $finRes = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $finalize, 'sh', $path, $tmpB64]);
            if ($finRes['exitcode'] !== 0) {
                throw new RuntimeException(trim($finRes['stderr'] ?: 'Failed finalizing file write.'));
            }
        } catch (\Throwable $e) {
            try {
                $this->guestAgent->setServer($server)->execWait(['rm', '-f', '--', $tmpB64]);
            } catch (\Throwable) {
            }
            throw $e;
        }
    }

    private function listWindowsDirectory(Server $server, string $rawPath): array
    {
        $path = $this->normalizeWindowsPath($rawPath);

        if ($path === '/' || $path === '') {
            $script = '$drives = @(Get-PSDrive -PSProvider FileSystem | Sort-Object Name | ForEach-Object {' . "\n"
                . '  $root = if ($_.Root) { $_.Root } else { "$($_.Name):\\" };' . "\n"
                . '  [PSCustomObject]@{ name = $root; path = $root; is_dir = $true; is_symlink = $false; symlink_target = $null; size = 0; modified = $null; permissions = "DRIVE" }' . "\n"
                . '});' . "\n"
                . 'ConvertTo-Json -InputObject $drives -Compress' . "\n";

            $out = trim($this->runPs($server, $script));
            $entries = $out !== '' ? (json_decode($out, true) ?: []) : [];

            return [
                'platform' => 'windows',
                'path' => '/',
                'parent' => null,
                'entries' => $entries,
            ];
        }

        $script = '$p = ' . $this->psQuote($path) . ";\n"
            . 'if (-not (Test-Path -LiteralPath $p -PathType Container)) { Write-Error "Directory does not exist"; exit 2 }' . "\n"
            . '$items = @(Get-ChildItem -LiteralPath $p -Force -ErrorAction SilentlyContinue | ForEach-Object {' . "\n"
            . '  $isDir = $_.PSIsContainer;' . "\n"
            . '  [PSCustomObject]@{' . "\n"
            . '    name = $_.Name;' . "\n"
            . '    path = $_.FullName;' . "\n"
            . '    is_dir = $isDir;' . "\n"
            . '    is_symlink = [bool]($_.Attributes -band [IO.FileAttributes]::ReparsePoint);' . "\n"
            . '    symlink_target = $null;' . "\n"
            . '    size = if ($isDir) { 0 } else { [int64]$_.Length };' . "\n"
            . '    modified = $_.LastWriteTimeUtc.ToString("o");' . "\n"
            . '    permissions = [string]$_.Mode' . "\n"
            . '  }' . "\n"
            . '});' . "\n"
            . 'ConvertTo-Json -InputObject $items -Compress' . "\n";

        $out = trim($this->runPs($server, $script));
        $entries = $out !== '' ? (json_decode($out, true) ?: []) : [];
        if (isset($entries['name'])) {
            $entries = [$entries];
        }

        usort($entries, fn ($a, $b) => (!empty($a['is_dir']) === !empty($b['is_dir']))
            ? strcasecmp((string) $a['name'], (string) $b['name'])
            : (!empty($a['is_dir']) ? -1 : 1));

        return [
            'platform' => 'windows',
            'path' => $path,
            'parent' => $this->parentWindowsPath($path),
            'entries' => $entries,
        ];
    }

    private function statWindowsPath(Server $server, string $path): array
    {
        $script = '$p = ' . $this->psQuote($path) . ";\n"
            . 'if (-not (Test-Path -LiteralPath $p)) { "MISSING"; exit 0 }' . "\n"
            . '$it = Get-Item -LiteralPath $p -Force;' . "\n"
            . 'if ($it.PSIsContainer) { "DIR|0" } else { "FILE|$($it.Length)" }' . "\n";

        $line = trim($this->runPs($server, $script));
        if ($line === 'MISSING' || $line === '') {
            return ['exists' => false, 'is_dir' => false, 'size' => 0];
        }
        if (str_starts_with($line, 'DIR')) {
            return ['exists' => true, 'is_dir' => true, 'size' => 0];
        }
        [, $sz] = array_pad(explode('|', $line, 2), 2, '0');

        return ['exists' => true, 'is_dir' => false, 'size' => (int) trim($sz)];
    }

    private function writeWindowsFileB64(Server $server, string $path, string $b64): void
    {
        $tmpName = 'convoy_upload_' . bin2hex(random_bytes(8)) . '.b64';
        $initScript = '$dst = ' . $this->psQuote($path) . ";\n"
            . '$parent = Split-Path -Parent $dst;' . "\n"
            . 'if ($parent -and -not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }' . "\n"
            . '$tmp = Join-Path $env:TEMP ' . $this->psQuote($tmpName) . ";\n"
            . '[IO.File]::WriteAllText($tmp, "");' . "\n"
            . 'Write-Output $tmp' . "\n";

        $tmpPath = trim($this->runPs($server, $initScript));

        try {
            $len = strlen($b64);
            for ($offset = 0; $offset < $len; $offset += self::WRITE_CHUNK_B64) {
                $chunk = substr($b64, $offset, self::WRITE_CHUNK_B64);
                $appendScript = '$tmp = ' . $this->psQuote($tmpPath) . ";\n"
                    . '$chunk = [Console]::In.ReadToEnd();' . "\n"
                    . '[IO.File]::AppendAllText($tmp, $chunk);' . "\n";
                $this->runPs($server, $appendScript, $chunk);
            }

            $finScript = '$dst = ' . $this->psQuote($path) . ";\n"
                . '$tmp = ' . $this->psQuote($tmpPath) . ";\n"
                . '$txt = [IO.File]::ReadAllText($tmp);' . "\n"
                . '$bytes = if ($txt.Length -gt 0) { [Convert]::FromBase64String($txt) } else { [byte[]]@() };' . "\n"
                . '[IO.File]::WriteAllBytes($dst, $bytes);' . "\n"
                . 'Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue;' . "\n";
            $this->runPs($server, $finScript);
        } catch (\Throwable $e) {
            try {
                $this->runPs($server, 'Remove-Item -LiteralPath ' . $this->psQuote($tmpPath) . ' -Force -ErrorAction SilentlyContinue');
            } catch (\Throwable) {
            }
            throw $e;
        }
    }


    /**
     * Read a specific byte range of a large file in chunks (for multi-MB/GB logs & text files).
     */
    public function readFileChunk(Server $server, string $rawPath, int $offset = 0, int $length = 262144): array
    {
        $platform = $this->requirePlatform($server);
        $path = $platform === 'windows' ? $this->normalizeWindowsPath($rawPath) : $this->normalizeLinuxPath($rawPath);

        $meta = $platform === 'windows'
            ? $this->statWindowsPath($server, $path)
            : $this->statLinuxPath($server, $path);

        if (!$meta['exists'] || $meta['is_dir']) {
            throw new RuntimeException('File does not exist or is a directory.');
        }

        $total = (int) $meta['size'];
        $offset = max(0, min($offset, max(0, $total)));
        $length = max(4096, min($length, 524288)); // max 512 KB per chunk view
        $readLen = min($length, max(0, $total - $offset));

        $bytes = $readLen > 0 ? $this->readByteRange($server, $platform, $path, $offset, $readLen) : '';
        $isBinary = str_contains($bytes, "\0");

        return [
            'path' => $path,
            'name' => $this->basenameFor($path, $platform),
            'platform' => $platform,
            'size' => $total,
            'is_binary' => $isBinary,
            'too_large' => false,
            'is_chunked' => true,
            'chunk_offset' => $offset,
            'chunk_length' => strlen($bytes),
            'has_more' => ($offset + strlen($bytes)) < $total,
            'content' => $isBinary ? null : mb_convert_encoding($bytes, 'UTF-8', 'UTF-8'),
        ];
    }

    /**
     * Stream a file in 384 KB chunks directly to a callback (supports large files without RAM spikes).
     */
    public function streamFile(Server $server, string $rawPath, callable $onChunk): array
    {
        $platform = $this->requirePlatform($server);
        $path = $platform === 'windows' ? $this->normalizeWindowsPath($rawPath) : $this->normalizeLinuxPath($rawPath);

        $meta = $platform === 'windows'
            ? $this->statWindowsPath($server, $path)
            : $this->statLinuxPath($server, $path);

        if (!$meta['exists'] || $meta['is_dir']) {
            throw new RuntimeException('Target file does not exist or is a directory.');
        }

        $size = (int) $meta['size'];
        $name = $this->basenameFor($path, $platform);

        return [
            'name' => $name,
            'size' => $size,
            'stream' => function () use ($server, $platform, $path, $size, $onChunk) {
                $chunkSize = self::READ_CHUNK_BYTES;
                for ($offset = 0; $offset < $size; $offset += $chunkSize) {
                    $len = min($chunkSize, $size - $offset);
                    $chunk = $this->readByteRange($server, $platform, $path, $offset, $len);
                    $onChunk($chunk);
                }
            },
        ];
    }

    /**
     * Initialize a chunked upload (up to 10 GB) directly onto the guest VM temp file.
     */
    public function initChunkedUpload(Server $server, string $directory, string $filename, int $totalSize): array
    {
        if ($totalSize < 0 || $totalSize > self::MAX_UPLOAD_BYTES) {
            throw new RuntimeException('File exceeds the 10 GB upload limit.');
        }

        $platform = $this->requirePlatform($server);
        $cleanDir = $platform === 'windows'
            ? $this->normalizeWindowsPath($directory)
            : $this->normalizeLinuxPath($directory);
        $safeName = basename(str_replace('\\', '/', $filename));
        if ($safeName === '' || $safeName === '.' || $safeName === '..') {
            throw new RuntimeException('Invalid filename.');
        }

        $sep = $platform === 'windows' ? '\\' : '/';
        $targetPath = $platform === 'windows'
            ? (str_ends_with($cleanDir, '\\') ? $cleanDir . $safeName : $cleanDir . '\\' . $safeName)
            : ($cleanDir === '/' ? '/' . $safeName : rtrim($cleanDir, '/') . '/' . $safeName);

        $id = bin2hex(random_bytes(8));

        if ($platform === 'windows') {
            $tmpName = "convoy_up_{$id}.part";
            $script = '$dst = ' . $this->psQuote($targetPath) . ";\n"
                . '$parent = Split-Path -Parent $dst;' . "\n"
                . 'if ($parent -and -not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }' . "\n"
                . '$tmp = Join-Path $env:TEMP ' . $this->psQuote($tmpName) . ";\n"
                . '[IO.File]::WriteAllBytes($tmp, [byte[]]@());' . "\n"
                . 'Write-Output $tmp' . "\n";
            $tmpPath = trim($this->runPs($server, $script));
        } else {
            $tmpPath = "/tmp/.convoy_up_{$id}.part";
            $res = $this->guestAgent->setServer($server)->execWait(
                ['/bin/sh', '-c', 'mkdir -p -- "$(dirname -- "$1")" && : > "$2"', 'sh', $targetPath, $tmpPath]
            );
            if ($res['exitcode'] !== 0) {
                throw new RuntimeException(trim($res['stderr'] ?: 'Failed to initialize upload.'));
            }
        }

        return [
            'upload_id' => $id,
            'platform' => $platform,
            'tmp_path' => $tmpPath,
            'target_path' => $targetPath,
        ];
    }

    /**
     * Append raw binary bytes directly to an in-progress guest temp upload file.
     */
    public function appendUploadChunk(Server $server, string $tmpPath, string $rawBytes): void
    {
        $platform = $this->requirePlatform($server);
        if ($rawBytes === '') {
            return;
        }
        $b64 = base64_encode($rawBytes);
        $len = strlen($b64);

        for ($offset = 0; $offset < $len; $offset += self::WRITE_CHUNK_B64) {
            $slice = substr($b64, $offset, self::WRITE_CHUNK_B64);
            if ($platform === 'windows') {
                $script = '$tmp = ' . $this->psQuote($tmpPath) . ";\n"
                    . '$b64 = [Console]::In.ReadToEnd();' . "\n"
                    . '$bytes = [Convert]::FromBase64String($b64);' . "\n"
                    . '$fs = [IO.File]::Open($tmp, [IO.FileMode]::Append, [IO.FileAccess]::Write);' . "\n"
                    . 'try { $fs.Write($bytes, 0, $bytes.Length) } finally { $fs.Dispose() }' . "\n";
                $this->runPs($server, $script, $slice);
            } else {
                $res = $this->guestAgent->setServer($server)->execWait(
                    ['/bin/sh', '-c', 'base64 -d >> "$1"', 'sh', $tmpPath],
                    $slice,
                );
                if ($res['exitcode'] !== 0) {
                    throw new RuntimeException(trim($res['stderr'] ?: 'Failed writing upload chunk.'));
                }
            }
        }
    }

    /**
     * Atomically move a completed chunked upload temp file to its final destination.
     */
    public function completeChunkedUpload(Server $server, string $tmpPath, string $targetPath): void
    {
        $platform = $this->requirePlatform($server);
        $target = $platform === 'windows' ? $this->normalizeWindowsPath($targetPath) : $this->normalizeLinuxPath($targetPath);

        if ($platform === 'windows') {
            $script = '$tmp = ' . $this->psQuote($tmpPath) . ";\n"
                . '$dst = ' . $this->psQuote($target) . ";\n"
                . 'Move-Item -LiteralPath $tmp -Destination $dst -Force' . "\n";
            $this->runPs($server, $script);
        } else {
            $script = 'if [ -e "$2" ]; then chmod --reference="$2" "$1" 2>/dev/null || true; fi; mv -f -- "$1" "$2"';
            $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $script, 'sh', $tmpPath, $target]);
            if ($res['exitcode'] !== 0) {
                throw new RuntimeException(trim($res['stderr'] ?: 'Failed to finalize uploaded file.'));
            }
        }
    }

    public function abortChunkedUpload(Server $server, string $tmpPath): void
    {
        $platform = $this->requirePlatform($server);
        if ($platform === 'windows') {
            $this->runPs($server, 'Remove-Item -LiteralPath ' . $this->psQuote($tmpPath) . ' -Force -ErrorAction SilentlyContinue');
        } else {
            $this->guestAgent->setServer($server)->execWait(['rm', '-f', '--', $tmpPath]);
        }
    }


    /**
     * Create a compressed archive backup of a specific guest directory/file path.
     */
    public function createPathBackup(Server $server, string $name, string $rawPath): array
    {
        $platform = $this->requirePlatform($server);
        $source = $platform === 'windows'
            ? $this->normalizeWindowsPath($rawPath)
            : $this->normalizeLinuxPath($rawPath);

        $safeName = preg_replace('/[^a-zA-Z0-9._-]+/', '-', trim($name)) ?: ('backup-' . date('Ymd-His'));

        if ($platform === 'windows') {
            $archivePath = "C:\\Backups\\{$safeName}.zip";
            $script = '$src = ' . $this->psQuote($source) . ";\n"
                . '$dst = ' . $this->psQuote($archivePath) . ";\n"
                . 'if (-not (Test-Path -LiteralPath $src)) { Write-Error "Path does not exist"; exit 1 }' . "\n"
                . '$dir = Split-Path -Parent $dst; if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }' . "\n"
                . 'Compress-Archive -LiteralPath $src -DestinationPath $dst -Force;' . "\n"
                . '(Get-Item -LiteralPath $dst).Length' . "\n";
            $size = (int) trim($this->runPs($server, $script));
        } else {
            $archivePath = "/var/backups/convoy/{$safeName}.tar.gz";
            $script = 'src="$1"; dst="$2"; '
                . 'if [ ! -e "$src" ]; then echo "Path does not exist" >&2; exit 1; fi; '
                . 'mkdir -p -- "$(dirname -- "$dst")"; '
                . 'tar -czf "$dst" -C "$(dirname -- "$src")" "$(basename -- "$src")" && stat -c "%s" "$dst"';
            $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $script, 'sh', $source, $archivePath], null, 60000);
            if ($res['exitcode'] !== 0) {
                throw new RuntimeException(trim($res['stderr'] ?: 'Failed creating path backup archive.'));
            }
            $size = (int) trim($res['stdout']);
        }

        return [
            'is_path_backup' => true,
            'source_path' => $source,
            'archive_path' => $archivePath,
            'size' => $size,
        ];
    }

    private function readByteRange(Server $server, string $platform, string $path, int $offset, int $len): string
    {
        if ($platform === 'windows') {
            $script = '$p = ' . $this->psQuote($path) . ";\n"
                . '$fs = [IO.File]::Open($p, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite);' . "\n"
                . 'try {' . "\n"
                . '  $fs.Seek(' . $offset . ', [IO.SeekOrigin]::Begin) | Out-Null;' . "\n"
                . '  $buf = New-Object byte[] ' . $len . ';' . "\n"
                . '  $read = $fs.Read($buf, 0, ' . $len . ');' . "\n"
                . '  if ($read -gt 0) { [Convert]::ToBase64String($buf, 0, $read) }' . "\n"
                . '} finally { $fs.Dispose() }' . "\n";
            $b64 = trim($this->runPs($server, $script));
        } else {
            $pyOrDd = 'if command -v python3 >/dev/null 2>&1; then '
                . 'python3 -c "import base64,sys; f=open(sys.argv[1],\"rb\"); f.seek(' . $offset . '); sys.stdout.write(base64.b64encode(f.read(' . $len . ')).decode())" "$1"; '
                . 'else '
                . 'dd if="$1" bs=1 skip=' . $offset . ' count=' . $len . ' 2>/dev/null | base64 | tr -d "\n"; '
                . 'fi';
            $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $pyOrDd, 'sh', $path]);
            if ($res['exitcode'] !== 0) {
                throw new RuntimeException(trim($res['stderr'] ?: 'Failed reading file chunk.'));
            }
            $b64 = trim($res['stdout']);
        }

        if ($b64 === '') {
            return '';
        }
        $decoded = base64_decode($b64, true);
        if ($decoded === false) {
            throw new RuntimeException('Corrupted base64 stream received from guest agent.');
        }

        return $decoded;
    }

    private function readBytesChunked(Server $server, string $platform, string $path, int $size): string
    {
        $buffer = '';
        $chunkSize = self::READ_CHUNK_BYTES;

        for ($offset = 0; $offset < $size; $offset += $chunkSize) {
            $len = min($chunkSize, $size - $offset);

            if ($platform === 'windows') {
                $script = '$p = ' . $this->psQuote($path) . ";\n"
                    . '$fs = [IO.File]::Open($p, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite);' . "\n"
                    . 'try {' . "\n"
                    . '  $fs.Seek(' . $offset . ', [IO.SeekOrigin]::Begin) | Out-Null;' . "\n"
                    . '  $buf = New-Object byte[] ' . $len . ';' . "\n"
                    . '  $read = $fs.Read($buf, 0, ' . $len . ');' . "\n"
                    . '  if ($read -gt 0) { [Convert]::ToBase64String($buf, 0, $read) }' . "\n"
                    . '} finally { $fs.Dispose() }' . "\n";
                $b64 = trim($this->runPs($server, $script));
            } else {
                $pyOrDd = 'if command -v python3 >/dev/null 2>&1; then '
                    . 'python3 -c "import base64,sys; f=open(sys.argv[1],\"rb\"); f.seek(' . $offset . '); sys.stdout.write(base64.b64encode(f.read(' . $len . ')).decode())" "$1"; '
                    . 'else '
                    . 'dd if="$1" bs=1 skip=' . $offset . ' count=' . $len . ' 2>/dev/null | base64 | tr -d "\n"; '
                    . 'fi';
                $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $pyOrDd, 'sh', $path]);
                if ($res['exitcode'] !== 0) {
                    throw new RuntimeException(trim($res['stderr'] ?: 'Failed reading file chunk.'));
                }
                $b64 = trim($res['stdout']);
            }

            if ($b64 !== '') {
                $decoded = base64_decode($b64, true);
                if ($decoded === false) {
                    throw new RuntimeException('Corrupted base64 stream received from guest agent.');
                }
                $buffer .= $decoded;
            }
        }

        return $buffer;
    }

    private function runPs(Server $server, string $script, ?string $stdin = null): string
    {
        $utf16 = mb_convert_encoding($script, 'UTF-16LE', 'UTF-8');
        $encoded = base64_encode($utf16);

        $res = $this->guestAgent->setServer($server)->execWait([
            'powershell.exe',
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-EncodedCommand',
            $encoded,
        ], $stdin, 30000);

        if ($res['exitcode'] !== 0) {
            $err = trim($res['stderr'] ?: $res['stdout'] ?: 'PowerShell guest command failed.');
            throw new RuntimeException(strip_tags($err));
        }

        return $res['stdout'];
    }

    private function psQuote(string $value): string
    {
        return "'" . str_replace("'", "''", $value) . "'";
    }

    private function normalizeLinuxPath(string $path): string
    {
        $path = trim($path);
        if ($path === '') {
            return '/';
        }
        $parts = [];
        foreach (explode('/', str_replace('\\', '/', $path)) as $seg) {
            if ($seg === '' || $seg === '.') {
                continue;
            }
            if ($seg === '..') {
                array_pop($parts);
                continue;
            }
            $parts[] = $seg;
        }

        return '/' . implode('/', $parts);
    }

    private function dirnameLinux(string $path): string
    {
        $dir = dirname($path);

        return $dir === '' ? '/' : $dir;
    }

    private function normalizeWindowsPath(string $path): string
    {
        $path = trim($path);
        if ($path === '' || $path === '/' || $path === '\\') {
            return '/';
        }
        $path = str_replace('/', '\\', $path);
        if (preg_match('/^([A-Za-z]):(.*)$/', $path, $m)) {
            $drive = strtoupper($m[1]) . ':';
            $rest = $m[2];
            $parts = [];
            foreach (explode('\\', $rest) as $seg) {
                if ($seg === '' || $seg === '.') {
                    continue;
                }
                if ($seg === '..') {
                    array_pop($parts);
                    continue;
                }
                $parts[] = $seg;
            }

            return empty($parts) ? ($drive . '\\') : ($drive . '\\' . implode('\\', $parts));
        }

        return 'C:\\' . ltrim($path, '\\');
    }

    private function parentWindowsPath(string $path): ?string
    {
        if ($path === '/' || $path === '') {
            return null;
        }
        if (preg_match('/^[A-Za-z]:\\\\?$/', $path)) {
            return '/';
        }
        $pos = strrpos(rtrim($path, '\\'), '\\');
        if ($pos === false) {
            return '/';
        }
        $parent = substr($path, 0, $pos);
        if (preg_match('/^[A-Za-z]:$/', $parent)) {
            return $parent . '\\';
        }

        return $parent === '' ? '/' : $parent;
    }

    private function basenameFor(string $path, string $platform): string
    {
        if ($platform === 'windows') {
            $trimmed = rtrim($path, '\\');
            $pos = strrpos($trimmed, '\\');

            return $pos === false ? $trimmed : substr($trimmed, $pos + 1);
        }

        return basename($path);
    }

    private function friendlyAgentError(ProxmoxConnectionException $e): string
    {
        $msg = $e->getMessage();
        $lower = strtolower($msg);

        if (str_contains($lower, 'not running')) {
            if (str_contains($lower, 'guest agent')) {
                return 'QEMU Guest Agent is not running inside this VM. Install/start qemu-guest-agent to use the built-in File Manager.';
            }

            return 'VM is currently powered off.';
        }

        if (str_contains($lower, 'timeout') || str_contains($lower, 'timed out')) {
            return 'QEMU Guest Agent timed out. Ensure qemu-guest-agent service is active.';
        }

        return 'Unable to reach QEMU Guest Agent on this VM.';
    }
}

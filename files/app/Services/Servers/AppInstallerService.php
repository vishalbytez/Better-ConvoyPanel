<?php

namespace Convoy\Services\Servers;

use Convoy\Models\Server;
use Convoy\Repositories\Proxmox\Server\ProxmoxGuestAgentRepository;
use RuntimeException;
use Throwable;

class AppInstallerService
{
    public function __construct(
        private ProxmoxGuestAgentRepository $guestAgent,
        private GuestFileManagerService $fileManager,
    ) {
    }

    /**
     * Catalog for the apps page. With $withDetection = false no command is run inside
     * the VM (fast path); installed flags then come from the detection cache, if any.
     */
    public function getCatalogForServer(Server $server, bool $withDetection = true): array
    {
        $osInfo = $this->fileManager->getOsInfo($server);
        $platform = $osInfo['platform'];

        $detection = $withDetection
            ? $this->getDetection($server)
            : \Illuminate\Support\Facades\Cache::get($this->detectionCacheKey($server));
        $installedMap = array_fill_keys($detection['installed'] ?? [], true);

        $apps = [];
        foreach (AppCatalog::all() as $app) {
            $apps[] = [
                'id' => $app['id'],
                'name' => $app['name'],
                'category' => $app['category'],
                'category_label' => $app['category_label'],
                'platforms' => $app['platforms'],
                'compatible' => in_array($platform, $app['platforms'], true),
                'description' => $app['description'],
                'est_time' => $app['est_time'],
                'fields' => $app['fields'],
                'post_install' => $app['post_install'],
                'installed' => (bool) ($installedMap[$app['id']] ?? false),
            ];
        }

        return [
            'os' => $osInfo,
            'package_managers' => $detection['package_managers'] ?? null,
            'detected' => $detection !== null,
            'apps' => $apps,
        ];
    }

    private function detectionCacheKey(Server $server): string
    {
        return "convoy:server:{$server->id}:apps_detection:v1";
    }

    public function forgetDetection(Server $server): void
    {
        \Illuminate\Support\Facades\Cache::forget($this->detectionCacheKey($server));
    }

    /**
     * Installed apps + package managers, detected inside the VM and cached for 60s.
     *
     * @return array{installed: string[], package_managers: string[]}
     */
    public function getDetection(Server $server, bool $fresh = false): array
    {
        $key = $this->detectionCacheKey($server);
        if (!$fresh && is_array($cached = \Illuminate\Support\Facades\Cache::get($key))) {
            return $cached;
        }

        $osInfo = $this->fileManager->getOsInfo($server);
        $platform = $osInfo['platform'];
        $result = ['installed' => [], 'package_managers' => []];

        if ($osInfo['guest_agent_running']) {
            $result['installed'] = array_keys(array_filter($this->detectInstalledApps($server, $platform)));
            if ($platform === 'linux') {
                $result['package_managers'] = $this->detectPackageManagers($server);
            }
        }

        \Illuminate\Support\Facades\Cache::put($key, $result, $osInfo['guest_agent_running'] ? 60 : 15);

        return $result;
    }

    public function startInstall(Server $server, string $appId, array $params = []): array
    {
        $app = AppCatalog::find($appId);
        if (!$app) {
            throw new RuntimeException('Application not found in catalog.');
        }

        $platform = $this->fileManager->requirePlatform($server);
        if (!in_array($platform, $app['platforms'], true)) {
            throw new RuntimeException("{$app['name']} is not supported on {$platform}.");
        }

        // Validate required fields
        $cleanParams = [];
        foreach ($app['fields'] as $field) {
            $k = $field['key'];
            $val = trim((string) ($params[$k] ?? ($field['default'] ?? '')));
            if (!empty($field['required']) && $val === '') {
                throw new RuntimeException("Missing required field: {$field['label']}");
            }
            $cleanParams[$k] = $val;
        }

        $jobId = bin2hex(random_bytes(8));

        if ($platform === 'windows') {
            $script = (string) ($app['script_windows'] ?? '');
            $envHeader = '';
            foreach ($cleanParams as $k => $v) {
                $safe = str_replace("'", "''", $v);
                $envHeader .= "\$env:PARAM_{$k} = '{$safe}'\n";
            }
            $fullScript = $envHeader . "\n" . $script . "\n";
            $this->launchWindowsJob($server, $jobId, $fullScript);
        } else {
            $script = (string) ($app['script_linux'] ?? '');
            $envHeader = "#!/usr/bin/env bash\n";
            foreach ($cleanParams as $k => $v) {
                $safe = str_replace("'", "'\"'\"'", $v);
                $envHeader .= "export PARAM_{$k}='{$safe}'\n";
            }
            $fullScript = $envHeader . "\n" . $script . "\n";
            $this->launchLinuxJob($server, $jobId, $fullScript);
        }

        $postInstall = $app['post_install'];
        foreach ($cleanParams as $k => $v) {
            $postInstall = str_replace('{{' . $k . '}}', $v, $postInstall);
        }

        return [
            'job_id' => $jobId,
            'app_id' => $app['id'],
            'app_name' => $app['name'],
            'platform' => $platform,
            'post_install' => $postInstall,
        ];
    }

    public function getJobStatus(Server $server, string $jobId): array
    {
        if (!preg_match('/^[a-f0-9]{16}$/', $jobId)) {
            throw new RuntimeException('Invalid job ID.');
        }

        $platform = $this->fileManager->requirePlatform($server);

        if ($platform === 'windows') {
            $script = '$st = Join-Path $env:TEMP "convoy_job_' . $jobId . '.status";' . "\n"
                . '$lg = Join-Path $env:TEMP "convoy_job_' . $jobId . '.log";' . "\n"
                . '$state = if (Test-Path $st) { (Get-Content $st -Raw).Trim() } else { "running" };' . "\n"
                . '$log = if (Test-Path $lg) { (Get-Content $lg -Tail 120) -join "`n" } else { "" };' . "\n"
                . 'Write-Output "STATE:$state";' . "\n"
                . 'Write-Output "---LOG---";' . "\n"
                . 'Write-Output $log' . "\n";
            $utf16 = mb_convert_encoding($script, 'UTF-16LE', 'UTF-8');
            $res = $this->guestAgent->setServer($server)->execWait([
                'powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
                '-EncodedCommand', base64_encode($utf16),
            ], null, 15000);
            $out = $res['stdout'];
        } else {
            $sh = 'st="/tmp/convoy_job_' . $jobId . '.status"; lg="/tmp/convoy_job_' . $jobId . '.log"; '
                . 'state=$(cat "$st" 2>/dev/null || echo "running"); '
                . 'printf "STATE:%s\n---LOG---\n" "$state"; '
                . 'tail -n 120 "$lg" 2>/dev/null || true';
            $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $sh], null, 15000);
            $out = $res['stdout'];
        }

        [$hdr, $log] = array_pad(explode("---LOG---\n", str_replace("\r\n", "\n", $out), 2), 2, '');
        $rawState = trim(str_replace('STATE:', '', trim($hdr)));

        $status = 'running';
        $exitCode = null;
        if (str_starts_with($rawState, 'done:')) {
            $exitCode = (int) substr($rawState, 5);
            $status = $exitCode === 0 ? 'completed' : 'failed';
        }

        return [
            'job_id' => $jobId,
            'status' => $status,
            'exit_code' => $exitCode,
            'log' => $log,
        ];
    }


    /**
     * Search or list ALL packages across APT, DNF/YUM, or Snap with true server-side pagination for infinite scroll.
     */
    public function searchPackages(
        Server $server,
        string $manager,
        string $query = '',
        bool $installedOnly = false,
        int $page = 1,
        int $perPage = 50,
    ): array {
        $platform = $this->fileManager->requirePlatform($server);
        if ($platform !== 'linux') {
            return [
                'manager' => $manager,
                'available' => false,
                'packages' => [],
                'page' => 1,
                'per_page' => $perPage,
                'total' => 0,
                'has_more' => false,
                'message' => 'Linux package managers are only available on Linux VMs.',
            ];
        }

        $q = trim($query);
        $page = max(1, $page);
        $perPage = max(10, min(100, $perPage));
        $startLine = (($page - 1) * $perPage) + 1;
        $endLine = $startLine + $perPage - 1;

        if ($manager === 'snap') {
            $check = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', 'command -v snap >/dev/null 2>&1 && echo YES || echo NO'], null, 5000);
            if (trim($check['stdout']) !== 'YES') {
                return [
                    'manager' => 'snap',
                    'available' => false,
                    'snapd_missing' => true,
                    'packages' => [],
                    'page' => $page,
                    'per_page' => $perPage,
                    'total' => 0,
                    'has_more' => false,
                    'message' => 'snapd is not installed on this VPS yet.',
                ];
            }

            $instRes = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', 'snap list 2>/dev/null | tail -n +2'], null, 10000);
            $installedSet = [];
            $installedList = [];
            foreach (explode("\n", trim($instRes['stdout'])) as $line) {
                $cols = preg_split('/\s+/', trim($line));
                if (count($cols) >= 2 && $cols[0] !== '') {
                    $installedSet[$cols[0]] = $cols[1];
                    if ($q === '' || stripos($cols[0], $q) !== false) {
                        $installedList[] = [
                            'name' => $cols[0],
                            'version' => $cols[1],
                            'publisher' => $cols[4] ?? '',
                            'summary' => 'Installed Snap package',
                            'installed' => true,
                        ];
                    }
                }
            }

            if ($installedOnly) {
                $total = count($installedList);
                $slice = array_slice($installedList, ($page - 1) * $perPage, $perPage);
                return [
                    'manager' => 'snap',
                    'available' => true,
                    'packages' => $slice,
                    'page' => $page,
                    'per_page' => $perPage,
                    'total' => $total,
                    'has_more' => ($page * $perPage) < $total,
                ];
            }

            // When browsing Snap Store without query, rotate through broad Snapcraft queries per page so scrolling is genuinely endless
            $browseSeeds = ['', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z'];
            if ($q === '') {
                $seed = $browseSeeds[($page - 1) % count($browseSeeds)];
                $hasMore = $page < count($browseSeeds);
                $findRes = $this->guestAgent->setServer($server)->execWait(
                    ['/bin/sh', '-c', 'snap find -- "$1" 2>/dev/null | tail -n +2 | head -n ' . $perPage, 'sh', $seed],
                    null,
                    15000
                );
                $packages = $this->parseSnapLines($findRes['stdout'], $installedSet);
                return [
                    'manager' => 'snap',
                    'available' => true,
                    'packages' => $packages,
                    'page' => $page,
                    'per_page' => $perPage,
                    'total' => count($browseSeeds) * $perPage,
                    'has_more' => $hasMore,
                ];
            }

            $findRes = $this->guestAgent->setServer($server)->execWait(
                ['/bin/sh', '-c', 'out=$(snap find -- "$1" 2>/dev/null | tail -n +2); tot=$(printf "%s\n" "$out" | grep -c .); printf "TOTAL:%s\n" "$tot"; printf "%s\n" "$out" | sed -n "' . $startLine . ',' . $endLine . 'p"', 'sh', $q],
                null,
                15000
            );
            [$total, $body] = $this->splitTotalHeader($findRes['stdout']);
            $packages = $this->parseSnapLines($body, $installedSet);

            return [
                'manager' => 'snap',
                'available' => true,
                'packages' => $packages,
                'page' => $page,
                'per_page' => $perPage,
                'total' => $total,
                'has_more' => ($page * $perPage) < $total,
            ];
        }

        if ($manager === 'dnf') {
            $pmCheck = $this->guestAgent->setServer($server)->execWait(
                ['/bin/sh', '-c', 'if command -v dnf >/dev/null 2>&1; then echo dnf; elif command -v yum >/dev/null 2>&1; then echo yum; else echo NONE; fi'],
                null,
                5000
            );
            $pm = trim($pmCheck['stdout']);
            if ($pm === 'NONE' || $pm === '') {
                return [
                    'manager' => 'dnf',
                    'available' => false,
                    'packages' => [],
                    'page' => $page,
                    'per_page' => $perPage,
                    'total' => 0,
                    'has_more' => false,
                    'message' => 'DNF / YUM is not available on this OS (RHEL / AlmaLinux / Rocky / CentOS / Fedora only).',
                ];
            }

            $rpmRes = $this->guestAgent->setServer($server)->execWait(
                ['/bin/sh', '-c', "rpm -qa --qf '%{NAME}\t%{VERSION}-%{RELEASE}\t%{SUMMARY}\n' 2>/dev/null | sort"],
                null,
                10000
            );
            $installedMap = [];
            $installedList = [];
            foreach (explode("\n", trim($rpmRes['stdout'])) as $line) {
                $parts = explode("\t", $line, 3);
                if (!empty($parts[0])) {
                    $installedMap[$parts[0]] = $parts[1] ?? '';
                    if ($installedOnly && ($q === '' || stripos($parts[0], $q) !== false || stripos($parts[2] ?? '', $q) !== false)) {
                        $installedList[] = [
                            'name' => $parts[0],
                            'version' => $parts[1] ?? '',
                            'summary' => $parts[2] ?? '',
                            'installed' => true,
                        ];
                    }
                }
            }

            if ($installedOnly) {
                $total = count($installedList);
                return [
                    'manager' => 'dnf',
                    'available' => true,
                    'packages' => array_slice($installedList, ($page - 1) * $perPage, $perPage),
                    'page' => $page,
                    'per_page' => $perPage,
                    'total' => $total,
                    'has_more' => ($page * $perPage) < $total,
                ];
            }

            if ($q === '') {
                $sh = 'out=$(' . $pm . ' -q list available 2>/dev/null | awk \'NR>1 && NF>=2 && index($1,".")>0 {print $1"\t"$2"\t"$3}\'); '
                    . 'tot=$(printf "%s\n" "$out" | grep -c .); printf "TOTAL:%s\n" "$tot"; '
                    . 'printf "%s\n" "$out" | sed -n "' . $startLine . ',' . $endLine . 'p"';
                $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $sh], null, 20000);
                [$total, $body] = $this->splitTotalHeader($res['stdout']);
                $packages = [];
                foreach (explode("\n", trim($body)) as $line) {
                    $cols = explode("\t", $line);
                    if (count($cols) >= 2 && $cols[0] !== '') {
                        $name = explode('.', $cols[0], 2)[0];
                        $packages[] = [
                            'name' => $name,
                            'version' => $cols[1],
                            'summary' => ($cols[2] ?? '') !== '' ? "Repository: {$cols[2]}" : 'RHEL repository package',
                            'installed' => isset($installedMap[$name]),
                        ];
                    }
                }
                return [
                    'manager' => 'dnf',
                    'available' => true,
                    'packages' => $packages,
                    'page' => $page,
                    'per_page' => $perPage,
                    'total' => $total,
                    'has_more' => ($page * $perPage) < $total,
                ];
            }

            $sh = 'out=$(' . $pm . ' -q search -- "$1" 2>/dev/null | grep " : "); '
                . 'tot=$(printf "%s\n" "$out" | grep -c .); printf "TOTAL:%s\n" "$tot"; '
                . 'printf "%s\n" "$out" | sed -n "' . $startLine . ',' . $endLine . 'p"';
            $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $sh, 'sh', $q], null, 20000);
            [$total, $body] = $this->splitTotalHeader($res['stdout']);
            $packages = [];
            foreach (explode("\n", trim($body)) as $line) {
                if (!str_contains($line, ' : ')) {
                    continue;
                }
                [$left, $summary] = explode(' : ', $line, 2);
                $name = trim(explode('.', trim($left), 2)[0]);
                if ($name === '') {
                    continue;
                }
                $packages[] = [
                    'name' => $name,
                    'version' => $installedMap[$name] ?? '',
                    'summary' => trim($summary),
                    'installed' => isset($installedMap[$name]),
                ];
            }

            return [
                'manager' => 'dnf',
                'available' => true,
                'packages' => $packages,
                'page' => $page,
                'per_page' => $perPage,
                'total' => $total,
                'has_more' => ($page * $perPage) < $total,
            ];
        }

        // APT full paginated library (all 60,000+ packages!)
        $instRes = $this->guestAgent->setServer($server)->execWait(
            ['/bin/sh', '-c', "dpkg-query -W -f='\${Package}\t\${Version}\t\${binary:Summary}\n' 2>/dev/null | sort"],
            null,
            10000
        );
        $installedMap = [];
        $installedList = [];
        foreach (explode("\n", trim($instRes['stdout'])) as $line) {
            $parts = explode("\t", $line, 3);
            if (!empty($parts[0])) {
                $installedMap[$parts[0]] = $parts[1] ?? '';
                if ($installedOnly && ($q === '' || stripos($parts[0], $q) !== false || stripos($parts[2] ?? '', $q) !== false)) {
                    $installedList[] = [
                        'name' => $parts[0],
                        'version' => $parts[1] ?? '',
                        'summary' => $parts[2] ?? '',
                        'installed' => true,
                    ];
                }
            }
        }

        if ($installedOnly) {
            $total = count($installedList);
            return [
                'manager' => 'apt',
                'available' => true,
                'packages' => array_slice($installedList, ($page - 1) * $perPage, $perPage),
                'page' => $page,
                'per_page' => $perPage,
                'total' => $total,
                'has_more' => ($page * $perPage) < $total,
            ];
        }

        if ($q === '') {
            $sh = 'out=$(apt-cache search . 2>/dev/null | sort); '
                . 'tot=$(printf "%s\n" "$out" | grep -c .); printf "TOTAL:%s\n" "$tot"; '
                . 'printf "%s\n" "$out" | sed -n "' . $startLine . ',' . $endLine . 'p"';
            $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $sh], null, 15000);
        } else {
            $sh = 'out=$(apt-cache search -- "$1" 2>/dev/null | sort); '
                . 'tot=$(printf "%s\n" "$out" | grep -c .); printf "TOTAL:%s\n" "$tot"; '
                . 'printf "%s\n" "$out" | sed -n "' . $startLine . ',' . $endLine . 'p"';
            $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $sh, 'sh', $q], null, 15000);
        }

        [$total, $body] = $this->splitTotalHeader($res['stdout']);
        $packages = [];
        foreach (explode("\n", trim($body)) as $line) {
            if (!str_contains($line, ' - ')) {
                continue;
            }
            [$name, $summary] = explode(' - ', $line, 2);
            $name = trim($name);
            if ($name === '') {
                continue;
            }
            $packages[] = [
                'name' => $name,
                'version' => $installedMap[$name] ?? '',
                'summary' => trim($summary),
                'installed' => isset($installedMap[$name]),
            ];
        }

        return [
            'manager' => 'apt',
            'available' => true,
            'packages' => $packages,
            'page' => $page,
            'per_page' => $perPage,
            'total' => $total,
            'has_more' => ($page * $perPage) < $total,
        ];
    }

    private function splitTotalHeader(string $raw): array
    {
        $raw = str_replace("\r\n", "\n", $raw);
        if (str_starts_with($raw, 'TOTAL:')) {
            $nl = strpos($raw, "\n");
            if ($nl !== false) {
                $total = (int) trim(substr($raw, 6, $nl - 6));
                return [$total, substr($raw, $nl + 1)];
            }
        }
        return [0, $raw];
    }

    private function parseSnapLines(string $body, array $installedSet): array
    {
        $packages = [];
        foreach (explode("\n", trim($body)) as $line) {
            $line = trim($line);
            if ($line === '') {
                continue;
            }
            $cols = preg_split('/\s+/', $line, 5);
            if (count($cols) < 2) {
                continue;
            }
            $name = $cols[0];
            if ($name === 'Name' || str_starts_with($name, '---')) { continue; }
            $packages[] = [
                'name' => $name,
                'version' => $cols[1] ?? '',
                'publisher' => $cols[2] ?? '',
                'summary' => trim($cols[4] ?? ($cols[3] ?? '')),
                'installed' => isset($installedSet[$name]),
            ];
        }
        return $packages;
    }

    /**
     * Launch an APT or Snap install/remove/update job in the background with live log streaming.
     */
    public function startPackageAction(Server $server, string $manager, string $action, string $package = ''): array
    {
        $platform = $this->fileManager->requirePlatform($server);
        if ($platform !== 'linux') {
            throw new RuntimeException('APT and Snap are only supported on Linux VMs.');
        }

        $pkg = trim($package);
        if ($action !== 'update' && $action !== 'install_snapd') {
            if ($pkg === '' || !preg_match('/^[a-zA-Z0-9][a-zA-Z0-9.+\-:_]*$/', $pkg)) {
                throw new RuntimeException('Invalid package name.');
            }
        }

        $jobId = bin2hex(random_bytes(8));
        $label = strtoupper($manager) . ' ' . $action . ($pkg !== '' ? " {$pkg}" : '');

        if ($action === 'install_snapd') {
            $script = "#!/usr/bin/env bash\nset -e\nexport DEBIAN_FRONTEND=noninteractive\necho '==> Installing snapd...'\nif command -v apt-get >/dev/null 2>&1; then apt-get update -y && apt-get install -y snapd; else PM=$(command -v dnf || command -v yum); $PM install -y epel-release || true; $PM install -y snapd; fi\nsystemctl enable --now snapd snapd.socket\necho '==> snapd installed successfully!'\n";
            $label = 'Install Snapd';
        } elseif ($manager === 'snap') {
            $qPkg = escapeshellarg($pkg);
            if ($action === 'remove') {
                $script = "#!/usr/bin/env bash\nset -e\necho '==> Removing snap package {$pkg}...'\nsnap remove {$qPkg}\necho '==> Removed {$pkg}.'\n";
            } else {
                $script = "#!/usr/bin/env bash\nset -e\necho '==> Installing snap package {$pkg}...'\nsnap install {$qPkg} || snap install {$qPkg} --classic\necho '==> Installed {$pkg} successfully!'\n";
            }
        } elseif ($manager === 'dnf') {
            $qPkg = escapeshellarg($pkg);
            $pmInit = 'PM=$(command -v dnf || command -v yum)';
            if ($action === 'update') {
                $script = "#!/usr/bin/env bash\nset -e\n{$pmInit}\necho '==> Refreshing DNF/YUM cache...'\n\$PM makecache -y\necho '==> Cache updated!'\n";
                $label = 'DNF Update';
            } elseif ($action === 'remove') {
                $script = "#!/usr/bin/env bash\nset -e\n{$pmInit}\necho '==> Removing {$pkg}...'\n\$PM remove -y {$qPkg}\necho '==> Removed {$pkg}.'\n";
            } else {
                $script = "#!/usr/bin/env bash\nset -e\n{$pmInit}\necho '==> Installing {$pkg}...'\n\$PM install -y {$qPkg}\necho '==> Installed {$pkg}!'\n";
            }
        } else {
            $qPkg = escapeshellarg($pkg);
            if ($action === 'update') {
                $script = "#!/usr/bin/env bash\nset -e\nexport DEBIAN_FRONTEND=noninteractive\necho '==> Updating APT package index...'\napt-get update -y\necho '==> APT cache updated!'\n";
                $label = 'APT Update';
            } elseif ($action === 'remove') {
                $script = "#!/usr/bin/env bash\nset -e\nexport DEBIAN_FRONTEND=noninteractive\necho '==> Removing APT package {$pkg}...'\napt-get remove -y {$qPkg}\necho '==> Removed {$pkg}.'\n";
            } else {
                $script = "#!/usr/bin/env bash\nset -e\nexport DEBIAN_FRONTEND=noninteractive\necho '==> Installing APT package {$pkg}...'\napt-get update -y && apt-get install -y {$qPkg}\necho '==> Installed {$pkg} successfully!'\n";
            }
        }

        $this->launchLinuxJob($server, $jobId, $script);

        return [
            'job_id' => $jobId,
            'app_id' => "{$manager}:{$pkg}",
            'app_name' => $label,
            'platform' => 'linux',
            'post_install' => "{$label} completed.",
        ];
    }

    private function launchLinuxJob(Server $server, string $jobId, string $scriptContent): void
    {
        $scriptPath = "/tmp/convoy_job_{$jobId}.sh";
        $logPath = "/tmp/convoy_job_{$jobId}.log";
        $statusPath = "/tmp/convoy_job_{$jobId}.status";

        $this->fileManager->writeFile($server, $scriptPath, $scriptContent);

        $launcher = sprintf(
            'chmod +x %s && echo "running" > %s && nohup bash -c \'bash %s > %s 2>&1; echo "done:$?" > %s\' >/dev/null 2>&1 &',
            escapeshellarg($scriptPath),
            escapeshellarg($statusPath),
            escapeshellarg($scriptPath),
            escapeshellarg($logPath),
            escapeshellarg($statusPath),
        );

        $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $launcher], null, 10000);
    }

    private function launchWindowsJob(Server $server, string $jobId, string $scriptContent): void
    {
        $wrapper = '$tmp = $env:TEMP;' . "\n"
            . '$sc = Join-Path $tmp "convoy_job_' . $jobId . '.ps1";' . "\n"
            . '$lg = Join-Path $tmp "convoy_job_' . $jobId . '.log";' . "\n"
            . '$st = Join-Path $tmp "convoy_job_' . $jobId . '.status";' . "\n"
            . '$b64 = [Console]::In.ReadToEnd();' . "\n"
            . '[IO.File]::WriteAllBytes($sc, [Convert]::FromBase64String($b64));' . "\n"
            . '[IO.File]::WriteAllText($st, "running");' . "\n"
            . '$runner = "& `"$sc`" *> `"$lg`"; `$ec = if (`$LASTEXITCODE) { `$LASTEXITCODE } else { 0 }; [IO.File]::WriteAllText(`"$st`", `"done:`$ec`")";' . "\n"
            . 'Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @("-NoProfile","-ExecutionPolicy","Bypass","-Command",$runner);' . "\n";

        $utf16 = mb_convert_encoding($wrapper, 'UTF-16LE', 'UTF-8');
        $this->guestAgent->setServer($server)->execWait([
            'powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
            '-EncodedCommand', base64_encode($utf16),
        ], base64_encode($scriptContent), 15000);
    }

    private function detectInstalledApps(Server $server, string $platform): array
    {
        $map = [];
        try {
            if ($platform === 'windows') {
                $checks = [];
                foreach (AppCatalog::all() as $app) {
                    if (!empty($app['check_windows'])) {
                        $checks[] = 'if (' . $app['check_windows'] . ') { "' . $app['id'] . '" }';
                    }
                }
                if (empty($checks)) {
                    return [];
                }
                $utf16 = mb_convert_encoding(implode("\n", $checks), 'UTF-16LE', 'UTF-8');
                $res = $this->guestAgent->setServer($server)->execWait([
                    'powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
                    '-EncodedCommand', base64_encode($utf16),
                ], null, 6000);
                foreach (explode("\n", trim($res['stdout'])) as $id) {
                    $id = trim($id);
                    if ($id !== '') {
                        $map[$id] = true;
                    }
                }
            } else {
                $checks = [];
                foreach (AppCatalog::all() as $app) {
                    if (!empty($app['check_linux'])) {
                        $checks[] = '(' . $app['check_linux'] . ') && echo "' . $app['id'] . '"';
                    }
                }
                if (empty($checks)) {
                    return [];
                }
                $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', implode('; ', $checks) . '; true'], null, 5000);
                foreach (explode("\n", trim($res['stdout'])) as $id) {
                    $id = trim($id);
                    if ($id !== '') {
                        $map[$id] = true;
                    }
                }
            }
        } catch (Throwable) {
        }

        return $map;
    }

    private function detectPackageManagers(Server $server): array
    {
        try {
            $res = $this->guestAgent->setServer($server)->execWait(
                ['/bin/sh', '-c', 'out=""; command -v apt-get >/dev/null 2>&1 && out="$out apt"; (command -v dnf >/dev/null 2>&1 || command -v yum >/dev/null 2>&1) && out="$out dnf"; out="$out snap"; echo "$out"'],
                null,
                4000
            );
            return array_values(array_filter(explode(' ', trim($res['stdout']))));
        } catch (Throwable) {
            return ['apt', 'snap'];
        }
    }
}

<?php

namespace Convoy\Http\Controllers\Client\Servers;

use Convoy\Http\Controllers\ApiController;
use Convoy\Models\Server;
use Convoy\Repositories\Proxmox\Server\ProxmoxGuestAgentRepository;
use Convoy\Services\Servers\ServerAuthService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

class SshKeysController extends ApiController
{
    private const USERNAME_RULE = ['nullable', 'string', 'max:64', 'regex:/^[a-zA-Z0-9._-]+$/'];

    public function __construct(
        private ProxmoxGuestAgentRepository $guestAgent,
        private ServerAuthService $authService,
    ) {
    }

    /**
     * List SSH keys installed on the server: cloud-init keys plus the
     * user's live authorized_keys file (read via QEMU Guest Agent).
     */
    public function index(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate(['username' => self::USERNAME_RULE]);
        $user = trim((string) ($validated['username'] ?? '')) ?: 'root';

        $cloudInit = $this->parseKeys($this->authService->getSSHKeys($server));

        $live = null;
        try {
            $script = 'u="$1"; '
                . 'h=$(getent passwd "$u" 2>/dev/null | cut -d: -f6); '
                . '[ -z "$h" ] && [ "$u" = "root" ] && h="/root"; '
                . '[ -z "$h" ] && exit 3; '
                . '[ -f "$h/.ssh/authorized_keys" ] && cat "$h/.ssh/authorized_keys"; exit 0';
            $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $script, 'sh', $user], null, 8000);
            if ($res['exitcode'] === 0) {
                $live = $this->parseKeys($res['stdout']);
            }
        } catch (Throwable) {
        }

        $keys = [];
        foreach ($cloudInit as $blob => $key) {
            $keys[$blob] = $key + ['in_cloud_init' => true, 'in_vm' => $live !== null && isset($live[$blob])];
        }
        foreach ($live ?? [] as $blob => $key) {
            if (!isset($keys[$blob])) {
                $keys[$blob] = $key + ['in_cloud_init' => false, 'in_vm' => true];
            }
        }

        return new JsonResponse([
            'data' => [
                'username' => $user,
                'live_available' => $live !== null,
                'keys' => array_values($keys),
            ],
        ]);
    }

    /**
     * Remove an SSH key from cloud-init and from the user's authorized_keys.
     */
    public function destroy(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'public_key' => ['required', 'string', 'max:8192'],
            'username' => self::USERNAME_RULE,
        ]);
        $user = trim((string) ($validated['username'] ?? '')) ?: 'root';

        $target = $this->parseKeys($validated['public_key']);
        if (empty($target)) {
            return new JsonResponse(['errors' => [['detail' => 'Invalid SSH public key.']]], 422);
        }
        $blob = array_key_first($target);

        // Cloud-init config
        $removedCloudInit = false;
        $existing = $this->authService->getSSHKeys($server);
        $kept = [];
        foreach (preg_split('/\r\n|\r|\n/', $existing) as $line) {
            if (trim($line) !== '' && str_contains($line, $blob)) {
                $removedCloudInit = true;
                continue;
            }
            $kept[] = $line;
        }
        if ($removedCloudInit) {
            $this->authService->updateSSHKeys($server, trim(implode("\n", $kept)));
        }

        // Live authorized_keys via guest agent
        $removedLive = false;
        try {
            $script = 'u="$1"; b="$2"; '
                . 'h=$(getent passwd "$u" 2>/dev/null | cut -d: -f6); '
                . '[ -z "$h" ] && [ "$u" = "root" ] && h="/root"; '
                . '[ -z "$h" ] && exit 3; '
                . 'f="$h/.ssh/authorized_keys"; [ -f "$f" ] || exit 4; '
                . 'grep -qF -- "$b" "$f" || exit 4; '
                . 't=$(mktemp) || exit 5; '
                . '{ grep -vF -- "$b" "$f" || true; } > "$t" && cat "$t" > "$f"; r=$?; rm -f "$t"; exit $r';
            $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $script, 'sh', $user, $blob], null, 8000);
            $removedLive = $res['exitcode'] === 0;
        } catch (Throwable) {
        }

        if (!$removedCloudInit && !$removedLive) {
            return new JsonResponse(['errors' => [['detail' => 'Key not found on this server, or the guest agent is not responding.']]], 404);
        }

        app(\Convoy\Services\Notifications\NotificationMailer::class)->sendForServer('ssh_key_removed', $server, [
            'username' => $user,
            'key_name' => $target[$blob]['comment'] !== '' ? $target[$blob]['comment'] : $target[$blob]['type'],
            'fingerprint' => $target[$blob]['fingerprint'],
        ]);

        return new JsonResponse([
            'data' => [
                'removed_cloud_init' => $removedCloudInit,
                'removed_live' => $removedLive,
            ],
        ]);
    }

    /**
     * @return array<string, array{type: string, key: string, comment: string, fingerprint: string, public_key: string}>
     */
    private function parseKeys(string $raw): array
    {
        $keys = [];
        foreach (preg_split('/\r\n|\r|\n/', $raw) as $line) {
            $line = trim($line);
            if ($line === '' || str_starts_with($line, '#')) {
                continue;
            }
            if (!preg_match('/(?:^|\s)((?:ssh-(?:rsa|dss|ed25519)|ecdsa-sha2-nistp\d+|sk-(?:ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com))\s+([A-Za-z0-9+\/=]+)(?:\s+(.*))?$/', $line, $m)) {
                continue;
            }
            $decoded = base64_decode($m[2], true);
            if ($decoded === false) {
                continue;
            }
            $keys[$m[2]] = [
                'type' => $m[1],
                'key' => $m[2],
                'comment' => trim($m[3] ?? ''),
                'fingerprint' => 'SHA256:' . rtrim(base64_encode(hash('sha256', $decoded, true)), '='),
                'public_key' => trim($m[1] . ' ' . $m[2] . ' ' . ($m[3] ?? '')),
            ];
        }

        return $keys;
    }
}

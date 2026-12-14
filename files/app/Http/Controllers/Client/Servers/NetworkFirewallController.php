<?php

namespace Convoy\Http\Controllers\Client\Servers;

use Convoy\Http\Controllers\ApiController;
use Convoy\Models\Server;
use Convoy\Repositories\Proxmox\Server\ProxmoxConfigRepository;
use Convoy\Repositories\Proxmox\Server\ProxmoxGuestAgentRepository;
use Convoy\Services\Servers\ServerAuthService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use phpseclib3\Crypt\EC;
use phpseclib3\Crypt\RSA;
use Throwable;

class NetworkFirewallController extends ApiController
{
    public function __construct(
        private ProxmoxGuestAgentRepository $guestAgent,
        private ProxmoxConfigRepository $configRepository,
        private ServerAuthService $authService,
    ) {
    }

    public function getFirewall(Server $server): JsonResponse
    {
        $server->loadMissing('node');
        $repo = $this->guestAgent->setServer($server);
        $client = $repo->getHttpClient()->withUrlParameters([
            'node' => $server->node->cluster,
            'server' => $server->vmid,
        ]);

        $internetEnabled = true;
        $nicFirewall = false;
        try {
            $cfg = $repo->getVmConfig();
            $net0 = (string) ($cfg['net0'] ?? '');
            $internetEnabled = !str_contains($net0, 'link_down=1');
            $nicFirewall = str_contains($net0, 'firewall=1');
        } catch (Throwable) {
        }

        $options = ['enable' => 0, 'policy_in' => 'ACCEPT', 'policy_out' => 'ACCEPT'];
        $rules = [];
        try {
            $optResp = $client->get('/api2/json/nodes/{node}/qemu/{server}/firewall/options')->json();
            if (is_array($optResp['data'] ?? null)) {
                $options = array_merge($options, $optResp['data']);
            }
            $rulesResp = $client->get('/api2/json/nodes/{node}/qemu/{server}/firewall/rules')->json();
            if (is_array($rulesResp['data'] ?? null)) {
                $rules = $rulesResp['data'];
            }
        } catch (Throwable) {
        }

        return new JsonResponse([
            'data' => [
                'internet_enabled' => $internetEnabled,
                'nic_firewall' => $nicFirewall,
                'firewall_enabled' => (bool) ($options['enable'] ?? false),
                'policy_in' => (string) ($options['policy_in'] ?? 'ACCEPT'),
                'policy_out' => (string) ($options['policy_out'] ?? 'ACCEPT'),
                'rules' => $rules,
            ],
        ]);
    }

    public function updateInternet(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'enabled' => ['required', 'boolean'],
        ]);

        $server->loadMissing('node');
        $cfg = $this->guestAgent->setServer($server)->getVmConfig();
        $net0 = (string) ($cfg['net0'] ?? '');
        if ($net0 === '') {
            return new JsonResponse(['errors' => [['detail' => 'Network interface net0 not found on VM.']]], 422);
        }

        $parts = array_values(array_filter(explode(',', $net0), fn ($p) => !str_starts_with(trim($p), 'link_down=')));
        if (!$validated['enabled']) {
            $parts[] = 'link_down=1';
        }
        $newNet0 = implode(',', $parts);

        $this->configRepository->setServer($server)->update(['net0' => $newNet0]);

        return new JsonResponse(['data' => ['internet_enabled' => (bool) $validated['enabled']]]);
    }

    public function updateFirewall(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'firewall_enabled' => ['required', 'boolean'],
            'policy_in' => ['required', 'in:ACCEPT,DROP,REJECT'],
            'policy_out' => ['required', 'in:ACCEPT,DROP,REJECT'],
        ]);

        $server->loadMissing('node');
        $repo = $this->guestAgent->setServer($server);

        // Ensure firewall=1 is enabled on net0 when enabling VM firewall
        if ($validated['firewall_enabled']) {
            try {
                $cfg = $repo->getVmConfig();
                $net0 = (string) ($cfg['net0'] ?? '');
                if ($net0 !== '' && !str_contains($net0, 'firewall=1')) {
                    $parts = array_values(array_filter(explode(',', $net0), fn ($p) => !str_starts_with(trim($p), 'firewall=')));
                    $parts[] = 'firewall=1';
                    $this->configRepository->setServer($server)->update(['net0' => implode(',', $parts)]);
                }
            } catch (Throwable) {
            }
        }

        $client = $repo->getHttpClient()->withUrlParameters([
            'node' => $server->node->cluster,
            'server' => $server->vmid,
        ]);

        $client->put('/api2/json/nodes/{node}/qemu/{server}/firewall/options', [
            'enable' => $validated['firewall_enabled'] ? 1 : 0,
            'policy_in' => $validated['policy_in'],
            'policy_out' => $validated['policy_out'],
        ]);

        return new JsonResponse(['data' => ['ok' => true]]);
    }

    public function addFirewallRule(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'type' => ['required', 'in:in,out'],
            'action' => ['required', 'in:ACCEPT,DROP,REJECT'],
            'proto' => ['nullable', 'in:tcp,udp,icmp'],
            'dport' => ['nullable', 'string', 'max:32'],
            'source' => ['nullable', 'string', 'max:64'],
            'comment' => ['nullable', 'string', 'max:120'],
        ]);

        $server->loadMissing('node');
        $client = $this->guestAgent->setServer($server)->getHttpClient()->withUrlParameters([
            'node' => $server->node->cluster,
            'server' => $server->vmid,
        ]);

        $payload = array_filter([
            'type' => $validated['type'],
            'action' => $validated['action'],
            'enable' => 1,
            'proto' => $validated['proto'] ?? null,
            'dport' => $validated['dport'] ?? null,
            'source' => $validated['source'] ?? null,
            'comment' => $validated['comment'] ?? null,
        ], fn ($v) => $v !== null && $v !== '');

        $client->post('/api2/json/nodes/{node}/qemu/{server}/firewall/rules', $payload);

        return new JsonResponse(['data' => ['created' => true]]);
    }

    public function deleteFirewallRule(Server $server, int $pos): JsonResponse
    {
        $server->loadMissing('node');
        $client = $this->guestAgent->setServer($server)->getHttpClient()->withUrlParameters([
            'node' => $server->node->cluster,
            'server' => $server->vmid,
            'pos' => $pos,
        ]);

        $client->delete('/api2/json/nodes/{node}/qemu/{server}/firewall/rules/{pos}');

        return new JsonResponse(['data' => ['deleted' => true]]);
    }

    public function generateSshKey(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'algorithm' => ['required', 'in:ed25519,rsa'],
            'comment' => ['nullable', 'string', 'max:120'],
        ]);

        $comment = trim((string) ($validated['comment'] ?? '')) ?: ("convoy-" . $server->uuid_short);

        if ($validated['algorithm'] === 'rsa') {
            $private = RSA::createKey(4096);
            $privateKey = $private->toString('PKCS8');
            $publicKey = trim($private->getPublicKey()->toString('OpenSSH', ['comment' => $comment]));
        } else {
            $private = EC::createKey('Ed25519');
            $privateKey = $private->toString('OpenSSH', ['comment' => $comment]);
            $publicKey = trim($private->getPublicKey()->toString('OpenSSH', ['comment' => $comment]));
        }

        $fingerprint = $private->getPublicKey()->getFingerprint('sha256');

        return new JsonResponse([
            'data' => [
                'algorithm' => $validated['algorithm'],
                'public_key' => $publicKey,
                'private_key' => $privateKey,
                'fingerprint' => 'SHA256:' . $fingerprint,
            ],
        ]);
    }

    public function installSshKey(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'public_key' => ['required', 'string', 'max:4096'],
            'username' => ['nullable', 'string', 'max:64', 'regex:/^[a-zA-Z0-9._-]+$/'],
        ]);

        $pubKey = trim($validated['public_key']);
        $existing = trim($this->authService->getSSHKeys($server));
        $merged = $existing === '' ? $pubKey : (str_contains($existing, $pubKey) ? $existing : ($existing . "\n" . $pubKey));
        $this->authService->updateSSHKeys($server, $merged);

        // Also apply live via QEMU Guest Agent on Linux so no reboot is needed
        $appliedLive = false;
        try {
            $user = trim((string) ($validated['username'] ?? '')) ?: 'root';
            $script = 'u="$1"; k="$2"; '
                . 'h=$(getent passwd "$u" 2>/dev/null | cut -d: -f6); '
                . '[ -z "$h" ] && [ "$u" = "root" ] && h="/root"; '
                . '[ -z "$h" ] && exit 1; '
                . 'mkdir -p "$h/.ssh" && chmod 700 "$h/.ssh"; '
                . 'touch "$h/.ssh/authorized_keys" && chmod 600 "$h/.ssh/authorized_keys"; '
                . 'grep -qxF "$k" "$h/.ssh/authorized_keys" || printf "%s\n" "$k" >> "$h/.ssh/authorized_keys"; '
                . 'chown -R "$u:$u" "$h/.ssh" 2>/dev/null || true';
            $res = $this->guestAgent->setServer($server)->execWait(['/bin/sh', '-c', $script, 'sh', $user, $pubKey], null, 8000);
            $appliedLive = $res['exitcode'] === 0;
        } catch (Throwable) {
        }

        $parts = preg_split('/\s+/', $pubKey, 3);
        $decoded = isset($parts[1]) ? base64_decode($parts[1], true) : false;
        app(\Convoy\Services\Notifications\NotificationMailer::class)->sendForServer('ssh_key_added', $server, [
            'username' => trim((string) ($validated['username'] ?? '')) ?: 'root',
            'key_name' => trim((string) ($parts[2] ?? '')) ?: (string) ($parts[0] ?? 'SSH key'),
            'fingerprint' => $decoded !== false ? 'SHA256:' . rtrim(base64_encode(hash('sha256', $decoded, true)), '=') : 'Unknown',
        ]);

        return new JsonResponse([
            'data' => [
                'installed' => true,
                'applied_live' => $appliedLive,
            ],
        ]);
    }
}

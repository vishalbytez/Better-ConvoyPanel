<?php

namespace Convoy\Repositories\Proxmox\Server;

use Convoy\Exceptions\Repository\Proxmox\ProxmoxConnectionException;
use Convoy\Models\Server;
use Convoy\Repositories\Proxmox\ProxmoxRepository;
use RuntimeException;
use Webmozart\Assert\Assert;

class ProxmoxGuestAgentRepository extends ProxmoxRepository
{
    /**
     * Get Guest Agent OS info.
     *
     * @return mixed
     *
     * @throws ProxmoxConnectionException
     */
    public function guestAgentOs()
    {
        Assert::isInstanceOf($this->server, Server::class);

        $response = $this->getHttpClient()
            ->withUrlParameters([
                'node' => $this->node->cluster,
                'server' => $this->server->vmid,
            ])
            ->get('/api2/json/nodes/{node}/qemu/{server}/agent/get-osinfo')
            ->json();

        return $this->getData($response);
    }

    /**
     * Update Guest Agent password for user.
     *
     * @return mixed
     *
     * @throws ProxmoxConnectionException
     */
    public function updateGuestAgentPassword(string $username, string $password)
    {
        Assert::isInstanceOf($this->server, Server::class);

        $params = [
            'username' => $username,
            'password' => $password,
        ];

        $response = $this->getHttpClient()
            ->withUrlParameters([
                'node' => $this->node->cluster,
                'server' => $this->server->vmid,
            ])
            ->post('/api2/json/nodes/{node}/qemu/{server}/agent/set-user-password', $params)
            ->json();

        return $this->getData($response);
    }

    /**
     * Start a command inside the guest via QEMU Guest Agent.
     */
    public function exec(array $command, ?string $inputData = null): int
    {
        Assert::isInstanceOf($this->server, Server::class);

        $payload = ['command' => array_values($command)];
        if ($inputData !== null && $inputData !== '') {
            $payload['input-data'] = $inputData;
        }

        $response = $this->getHttpClient()
            ->withUrlParameters([
                'node' => $this->node->cluster,
                'server' => $this->server->vmid,
            ])
            ->post('/api2/json/nodes/{node}/qemu/{server}/agent/exec', $payload)
            ->json();

        $data = $this->getData($response);

        return (int) ($data['pid'] ?? 0);
    }

    /**
     * Poll the execution status of a guest-exec PID.
     */
    public function execStatus(int $pid): array
    {
        Assert::isInstanceOf($this->server, Server::class);

        $response = $this->getHttpClient()
            ->withUrlParameters([
                'node' => $this->node->cluster,
                'server' => $this->server->vmid,
            ])
            ->get('/api2/json/nodes/{node}/qemu/{server}/agent/exec-status', [
                'pid' => $pid,
            ])
            ->json();

        $data = $this->getData($response);

        return is_array($data) ? $data : [];
    }

    /**
     * Execute a command synchronously via QEMU Guest Agent until completion or timeout.
     *
     * @return array{exitcode: int, stdout: string, stderr: string, truncated: bool}
     */
    public function execWait(array $command, ?string $inputData = null, int $timeoutMs = 20000): array
    {
        $pid = $this->exec($command, $inputData);
        if ($pid <= 0) {
            throw new RuntimeException('Failed to start guest command.');
        }

        $elapsedMs = 0;
        $delays = [35, 50, 75, 100, 150, 200];
        $idx = 0;

        while ($elapsedMs < $timeoutMs) {
            $sleepMs = $delays[min($idx, count($delays) - 1)];
            usleep($sleepMs * 1000);
            $elapsedMs += $sleepMs;
            $idx++;

            $status = $this->execStatus($pid);
            if (!empty($status['exited'])) {
                return [
                    'exitcode' => (int) ($status['exitcode'] ?? 0),
                    'stdout' => (string) ($status['out-data'] ?? ''),
                    'stderr' => (string) ($status['err-data'] ?? ''),
                    'truncated' => !empty($status['out-truncated']) || !empty($status['err-truncated']),
                ];
            }
        }

        throw new RuntimeException("Guest command timed out after {$timeoutMs}ms.");
    }

    /**
     * Read a file via QEMU Guest Agent native file-read endpoint.
     *
     * @return array{content: string, bytes_read: int, truncated: bool}
     */
    public function fileRead(string $path): array
    {
        Assert::isInstanceOf($this->server, Server::class);

        $response = $this->getHttpClient()
            ->withUrlParameters([
                'node' => $this->node->cluster,
                'server' => $this->server->vmid,
            ])
            ->get('/api2/json/nodes/{node}/qemu/{server}/agent/file-read', [
                'file' => $path,
            ])
            ->json();

        $data = $this->getData($response);

        return [
            'content' => (string) ($data['content'] ?? ''),
            'bytes_read' => (int) ($data['bytes-read'] ?? 0),
            'truncated' => !empty($data['truncated']),
        ];
    }

    /**
     * Write a file via QEMU Guest Agent native file-write endpoint.
     */
    public function fileWrite(string $path, string $content, bool $encode = true): void
    {
        Assert::isInstanceOf($this->server, Server::class);

        $this->getHttpClient()
            ->withUrlParameters([
                'node' => $this->node->cluster,
                'server' => $this->server->vmid,
            ])
            ->post('/api2/json/nodes/{node}/qemu/{server}/agent/file-write', [
                'file' => $path,
                'content' => $content,
                'encode' => $encode ? 1 : 0,
            ]);
    }

    /**
     * Get filesystem info (used/total bytes per mount) via QEMU Guest Agent.
     */
    public function getFsInfo(): array
    {
        Assert::isInstanceOf($this->server, Server::class);

        $response = $this->getHttpClient()
            ->withUrlParameters([
                'node' => $this->node->cluster,
                'server' => $this->server->vmid,
            ])
            ->get('/api2/json/nodes/{node}/qemu/{server}/agent/get-fsinfo')
            ->json();

        $data = $this->getData($response);
        $result = is_array($data) ? ($data['result'] ?? $data) : [];

        return is_array($result) ? $result : [];
    }

    /**
     * Get Proxmox QEMU VM configuration (serial0, vga, ostype, etc.).
     */
    public function getVmConfig(): array
    {
        Assert::isInstanceOf($this->server, Server::class);

        $response = $this->getHttpClient()
            ->withUrlParameters([
                'node' => $this->node->cluster,
                'server' => $this->server->vmid,
            ])
            ->get('/api2/json/nodes/{node}/qemu/{server}/config')
            ->json();

        $data = $this->getData($response);

        return is_array($data) ? $data : [];
    }
}

<?php

namespace Convoy\Http\Controllers\Client\Servers;

use Convoy\Enums\Server\ConsoleType;
use Convoy\Enums\Server\PowerAction;
use Convoy\Http\Controllers\ApiController;
use Convoy\Http\Requests\Client\Servers\CreateConsoleSessionRequest;
use Convoy\Http\Requests\Client\Servers\SendPowerCommandRequest;
use Convoy\Models\Server;
use Convoy\Repositories\Proxmox\Server\ProxmoxGuestAgentRepository;
use Convoy\Repositories\Proxmox\Server\ProxmoxPowerRepository;
use Convoy\Repositories\Proxmox\Server\ProxmoxServerRepository;
use Convoy\Services\Coterm\CotermJWTService;
use Convoy\Services\Servers\ServerConsoleService;
use Convoy\Services\Servers\ServerDetailService;
use Convoy\Services\Servers\VncService;
use Convoy\Transformers\Client\ServerDetailTransformer;
use Convoy\Transformers\Client\ServerStateTransformer;
use Convoy\Transformers\Client\ServerTerminalTransformer;
use Convoy\Transformers\Client\ServerTransformer;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Cache;

class ServerController extends ApiController
{
    public function __construct(
        private CotermJWTService        $cotermJWTService,
        private ServerConsoleService    $consoleService,
        private ServerDetailService     $detailService,
        private ProxmoxServerRepository $serverRepository,
        private ProxmoxPowerRepository  $powerRepository,
    )
    {
    }

    public function index(Server $server)
    {
        return fractal($server, new ServerTransformer())->respond();
    }

    public function details(Server $server)
    {
        return fractal(
            $this->detailService->getByProxmox($server), new ServerDetailTransformer(),
        )->respond();
    }

    public function getState(Server $server)
    {
        return fractal()->item(
            $this->serverRepository->setServer($server)->getState(), new ServerStateTransformer(),
        )->respond();
    }

    public function diskUsage(Server $server, ProxmoxGuestAgentRepository $guestAgent)
    {
        $data = Cache::remember("server:{$server->id}:disk_usage", 30, function () use ($server, $guestAgent) {
            try {
                $filesystems = $guestAgent->setServer($server)->getFsInfo();
            } catch (\Throwable) {
                return ['available' => false, 'used' => null, 'total' => null];
            }

            $ignoredTypes = ['squashfs', 'iso9660', 'tmpfs', 'devtmpfs', 'overlay', 'udf', 'cdfs'];
            $seen = [];
            $used = 0;
            $total = 0;

            foreach ($filesystems as $fs) {
                if (!is_array($fs) || empty($fs['disk']) || !isset($fs['total-bytes'], $fs['used-bytes'])) {
                    continue;
                }
                if (in_array(strtolower((string) ($fs['type'] ?? '')), $ignoredTypes, true)) {
                    continue;
                }

                $key = ($fs['disk'][0]['dev'] ?? $fs['disk'][0]['serial'] ?? $fs['name'] ?? $fs['mountpoint'] ?? '') . ':' . $fs['total-bytes'];
                if (isset($seen[$key])) {
                    continue;
                }
                $seen[$key] = true;

                $used += (int) $fs['used-bytes'];
                $total += (int) $fs['total-bytes'];
            }

            if ($total <= 0) {
                return ['available' => false, 'used' => null, 'total' => null];
            }

            return ['available' => true, 'used' => $used, 'total' => $total];
        });

        return new JsonResponse(['data' => $data]);
    }

    public function updateState(Server $server, SendPowerCommandRequest $request)
    {
        $this->powerRepository->setServer($server)
                              ->send($request->enum('state', PowerAction::class));

        return $this->returnNoContent();
    }

    public function createConsoleSession(CreateConsoleSessionRequest $request, Server $server)
    {
        $server->node->loadMissing('coterm');

        if ($coterm = $server->node->coterm) {
            return new JsonResponse([
                'data' => [
                    'is_tls_enabled' => $coterm->is_tls_enabled,
                    'fqdn' => $coterm->fqdn,
                    'port' => $coterm->port,
                    'token' => $this->cotermJWTService->handle(
                        $server, $request->user(), $request->enum('type', ConsoleType::class),
                    )
                                                      ->toString(),
                ],
            ]);
        } else {
            $data = $this->consoleService->createConsoleUserCredentials($server);

            return fractal()->item([
                'ticket' => $data->ticket,
                'node' => $server->node->cluster,
                'vmid' => $server->vmid,
                'fqdn' => $server->node->fqdn,
                'port' => $server->node->port,
            ], new ServerTerminalTransformer())->respond();
        }
    }
}

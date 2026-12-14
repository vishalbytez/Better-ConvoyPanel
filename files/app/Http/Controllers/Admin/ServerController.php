<?php

namespace Convoy\Http\Controllers\Admin;

use Convoy\Data\Server\Deployments\ServerDeploymentData;
use Convoy\Enums\Server\PowerAction;
use Convoy\Enums\Server\Status;
use Convoy\Enums\Server\SuspensionAction;
use Convoy\Exceptions\Repository\Proxmox\ProxmoxConnectionException;
use Convoy\Http\Controllers\ApiController;
use Convoy\Http\Requests\Admin\Servers\Settings\UpdateBuildRequest;
use Convoy\Http\Requests\Admin\Servers\Settings\UpdateGeneralInfoRequest;
use Convoy\Http\Requests\Admin\Servers\StoreServerRequest;
use Convoy\Models\Filters\FiltersServerByAddressPoolId;
use Convoy\Models\Filters\FiltersServerWildcard;
use Convoy\Models\Server;
use Convoy\Models\Template;
use Convoy\Repositories\Proxmox\Server\ProxmoxConfigRepository;
use Convoy\Repositories\Proxmox\Server\ProxmoxPowerRepository;
use Convoy\Repositories\Proxmox\Server\ProxmoxServerRepository;
use Convoy\Services\Servers\CloudinitService;
use Convoy\Services\Servers\NetworkService;
use Convoy\Services\Servers\ServerBuildDispatchService;
use Convoy\Services\Servers\ServerCreationService;
use Convoy\Services\Servers\ServerDeletionService;
use Convoy\Services\Servers\ServerSuspensionService;
use Convoy\Services\Servers\SyncBuildService;
use Convoy\Transformers\Admin\ServerBuildTransformer;
use Convoy\Transformers\Client\ServerStateTransformer;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Spatie\QueryBuilder\AllowedFilter;
use Spatie\QueryBuilder\QueryBuilder;
use Symfony\Component\HttpKernel\Exception\ServiceUnavailableHttpException;

class ServerController extends ApiController
{
    public function __construct(
        private ConnectionInterface        $connection,
        private ServerDeletionService      $deletionService,
        private NetworkService             $networkService,
        private ServerSuspensionService    $suspensionService,
        private ServerCreationService      $creationService,
        private CloudinitService           $cloudinitService,
        private SyncBuildService           $buildModificationService,
        private ServerBuildDispatchService $buildDispatchService,
    )
    {
    }

    public function index(Request $request)
    {
        $servers = QueryBuilder::for(Server::query())
                               ->with(['addresses', 'user', 'node'])
                               ->defaultSort('-id')
                               ->allowedFilters(
                                   [
                                       AllowedFilter::custom(
                                           '*', new FiltersServerWildcard(),
                                       ),
                                       AllowedFilter::custom(
                                           'address_pool_id',
                                           new FiltersServerByAddressPoolId(),
                                       ),
                                       AllowedFilter::exact('node_id'),
                                       AllowedFilter::exact('user_id'),
                                       'name',
                                   ],
                               )
                               ->paginate(min($request->query('per_page', 50), 100))->appends(
                $request->query(),
            );

        return fractal($servers, new ServerBuildTransformer())->parseIncludes($request->include)
                                                              ->respond();
    }

    public function show(Request $request, Server $server)
    {
        $server->load(['addresses', 'user', 'node']);

        return fractal($server, new ServerBuildTransformer())->parseIncludes($request->include)
                                                             ->respond();
    }

    public function store(StoreServerRequest $request)
    {
        $server = $this->creationService->handle($request->validated());

        $server->load(['addresses', 'user', 'node']);

        return fractal($server, new ServerBuildTransformer())->parseIncludes(['user', 'node'])
                                                             ->respond();
    }

    public function update(UpdateGeneralInfoRequest $request, Server $server)
    {
        $this->connection->transaction(function () use ($request, $server) {
            if ($request->hostname !== $server->hostname && !empty($request->hostname)) {
                try {
                    $this->cloudinitService->updateHostname($server, $request->hostname);
                } catch (ProxmoxConnectionException) {
                    throw new ServiceUnavailableHttpException(
                        message: "Server {$server->uuid} failed to sync hostname.",
                    );
                }
            }

            $server->update($request->validated());
        });

        $server->load(['addresses', 'user', 'node']);

        return fractal($server, new ServerBuildTransformer())->parseIncludes(['user', 'node'])
                                                             ->respond();
    }

    public function updateBuild(UpdateBuildRequest $request, Server $server)
    {
        $server->update($request->safe()->except('address_ids'));

        $this->networkService->updateAddresses($server, $request->address_ids ?? []);

        try {
            $this->buildModificationService->handle($server);
        } catch (ProxmoxConnectionException $e) {
            // do nothing
        }

        $server->load(['addresses', 'user', 'node']);

        return fractal($server, new ServerBuildTransformer())->parseIncludes(['user', 'node'])
                                                             ->respond();
    }

    public function suspend(Server $server)
    {
        $this->suspensionService->toggle($server);

        return $this->returnNoContent();
    }

    public function unsuspend(Server $server)
    {
        $this->suspensionService->toggle($server, SuspensionAction::UNSUSPEND);

        return $this->returnNoContent();
    }

    public function getState(Server $server, ProxmoxServerRepository $serverRepository)
    {
        return fractal()->item(
            $serverRepository->setServer($server)->getState(),
            new ServerStateTransformer(),
        )->respond();
    }

    public function power(Request $request, Server $server, ProxmoxPowerRepository $powerRepository): JsonResponse
    {
        $validated = $request->validate([
            'action' => ['required', 'string', Rule::in(['start', 'restart', 'shutdown', 'kill', 'reset'])],
        ]);

        $powerRepository->setServer($server)->send(PowerAction::from($validated['action']));

        return new JsonResponse(['data' => ['action' => $validated['action']]]);
    }

    public function bulk(Request $request, ProxmoxPowerRepository $powerRepository): JsonResponse
    {
        $validated = $request->validate([
            'server_ids' => ['required', 'array', 'min:1', 'max:50'],
            'server_ids.*' => ['required', 'string'],
            'action' => ['required', 'string', Rule::in(['start', 'restart', 'shutdown', 'suspend', 'unsuspend'])],
        ]);

        $action = $validated['action'];
        $succeeded = [];
        $failed = [];

        $servers = Server::whereIn('uuid_short', $validated['server_ids'])
            ->orWhereIn('uuid', $validated['server_ids'])
            ->get();

        foreach ($servers as $server) {
            try {
                if ($action === 'suspend') {
                    $this->suspensionService->toggle($server);
                } elseif ($action === 'unsuspend') {
                    $this->suspensionService->toggle($server, SuspensionAction::UNSUSPEND);
                } else {
                    $powerRepository->setServer($server)->send(PowerAction::from($action));
                }
                $succeeded[] = $server->uuid_short;
            } catch (\Throwable $e) {
                $failed[] = [
                    'id' => $server->uuid_short,
                    'name' => $server->name,
                    'error' => $e->getMessage(),
                ];
            }
        }

        return new JsonResponse([
            'data' => [
                'succeeded' => $succeeded,
                'failed' => $failed,
            ],
        ]);
    }

    private function checkProxmoxConfig(Server $server, ProxmoxConfigRepository $configRepository): array
    {
        try {
            $configRepository->setServer($server)->getConfig();
            return [
                'proxmox_reachable' => true,
                'config_exists' => true,
                'message' => "VMID {$server->vmid} config exists on Proxmox.",
            ];
        } catch (ProxmoxConnectionException $e) {
            $raw = $e->getMessage();
            $missing = str_contains(strtolower($raw), 'does not exist')
                || str_contains(strtolower($raw), 'no such')
                || ($e->getCode() === 500);

            return [
                'proxmox_reachable' => true,
                'config_exists' => !$missing ? true : false,
                'message' => $missing
                    ? "Configuration file for VMID {$server->vmid} does not exist on Proxmox."
                    : $raw,
            ];
        } catch (\Throwable $e) {
            return [
                'proxmox_reachable' => false,
                'config_exists' => false,
                'message' => 'Could not reach Proxmox node: ' . $e->getMessage(),
            ];
        }
    }

    public function provisionCheck(Server $server, ProxmoxConfigRepository $configRepository): JsonResponse
    {
        $server->loadMissing(['node.templateGroups.templates']);
        $check = $this->checkProxmoxConfig($server, $configRepository);

        $templates = [];
        if ($server->node) {
            foreach ($server->node->templateGroups as $group) {
                foreach ($group->templates as $tpl) {
                    $templates[] = [
                        'uuid' => $tpl->uuid,
                        'id' => $tpl->id,
                        'name' => $tpl->name,
                        'group_name' => $group->name,
                        'vmid' => $tpl->vmid,
                    ];
                }
            }
        }

        $suggestedTemplateUuid = null;
        try {
            $failedBuild = DB::table('failed_jobs')
                ->where('payload', 'like', '%BuildServerJob%')
                ->where('payload', 'like', '%serverId";i:' . $server->id . ';%')
                ->orderByDesc('id')
                ->first();

            if ($failedBuild && preg_match('/templateId";i:(\d+);/', $failedBuild->payload, $m)) {
                $tpl = Template::find((int) $m[1]);
                if ($tpl && $tpl->group && $tpl->group->node_id === $server->node_id) {
                    $suggestedTemplateUuid = $tpl->uuid;
                }
            }
        } catch (\Throwable) {
            // Optional suggestion
        }

        return new JsonResponse([
            'data' => [
                'server_id' => $server->uuid_short,
                'vmid' => $server->vmid,
                'status' => $server->status,
                'proxmox_reachable' => $check['proxmox_reachable'],
                'config_exists' => $check['config_exists'],
                'message' => $check['message'],
                'templates' => $templates,
                'suggested_template_uuid' => $suggestedTemplateUuid,
            ],
        ]);
    }

    public function retryProvision(Request $request, Server $server, ProxmoxConfigRepository $configRepository): JsonResponse
    {
        $validated = $request->validate([
            'template_uuid' => ['required', 'string'],
            'account_password' => ['nullable', 'string', 'min:6'],
            'start_on_completion' => ['boolean'],
            'regenerate_vmid' => ['boolean'],
            'mode' => ['nullable', 'string', Rule::in(['auto', 'create', 'rebuild', 'sync'])],
        ]);

        $template = Template::with('group')
            ->where('uuid', '=', $validated['template_uuid'])
            ->firstOrFail();

        if (!$template->group || $template->group->node_id !== $server->node_id) {
            return new JsonResponse([
                'message' => 'Selected template does not belong to this server\'s node.',
            ], 422);
        }

        $check = $this->checkProxmoxConfig($server, $configRepository);
        if (!$check['proxmox_reachable']) {
            return new JsonResponse([
                'message' => $check['message'],
            ], 503);
        }

        $mode = $validated['mode'] ?? 'auto';
        $configExists = $check['config_exists'];

        if ($mode === 'create' && $configExists) {
            return new JsonResponse([
                'message' => "VM config already exists on Proxmox for VMID {$server->vmid}. Choose Rebuild or Sync instead.",
            ], 409);
        }

        if (!$configExists && !empty($validated['regenerate_vmid'])) {
            $server->vmid = $this->creationService->generateUniqueVmId($server->node_id);
            $server->save();
            $server->refresh();
        }

        $startOnCompletion = (bool) ($validated['start_on_completion'] ?? true);
        $accountPassword = $validated['account_password'] ?? null;

        if (!$configExists) {
            $deployment = ServerDeploymentData::from([
                'server' => $server,
                'template' => $template,
                'account_password' => $accountPassword,
                'should_create_server' => true,
                'start_on_completion' => $startOnCompletion,
            ]);
            \Convoy\Models\PendingDeployment::where('server_id', $server->id)->delete();
            $this->buildDispatchService->build($deployment, true);
            $dispatchedMode = 'create';
        } elseif ($mode === 'rebuild') {
            $deployment = ServerDeploymentData::from([
                'server' => $server,
                'template' => $template,
                'account_password' => $accountPassword,
                'should_create_server' => true,
                'start_on_completion' => $startOnCompletion,
            ]);
            \Convoy\Models\PendingDeployment::where('server_id', $server->id)->delete();
            $this->buildDispatchService->rebuild($deployment, true);
            $dispatchedMode = 'rebuild';
        } else {
            $deployment = ServerDeploymentData::from([
                'server' => $server,
                'template' => $template,
                'account_password' => $accountPassword,
                'should_create_server' => false,
                'start_on_completion' => $startOnCompletion,
            ]);
            \Convoy\Models\PendingDeployment::where('server_id', $server->id)->delete();
            $this->buildDispatchService->build($deployment, true);
            $dispatchedMode = 'sync';
        }

        return new JsonResponse([
            'data' => [
                'id' => $server->uuid_short,
                'vmid' => $server->vmid,
                'status' => Status::INSTALLING->value,
                'mode' => $dispatchedMode,
            ],
        ]);
    }

    public function destroy(Request $request, Server $server)
    {
        $this->connection->transaction(function () use ($server, $request) {
            $server->update(['status' => Status::DELETING->value]);

            $this->deletionService->handle($server, $request->input('no_purge', false));
        });

        return $this->returnNoContent();
    }
}

<?php

namespace Convoy\Services\Servers;

use Convoy\Data\Server\Deployments\ServerDeploymentData;
use Convoy\Enums\Server\PowerAction;
use Convoy\Enums\Server\State;
use Convoy\Enums\Server\Status;
use Convoy\Jobs\Server\BuildServerJob;
use Convoy\Jobs\Server\DeleteServerJob;
use Convoy\Jobs\Server\MonitorStateJob;
use Convoy\Jobs\Server\SendPowerCommandJob;
use Convoy\Jobs\Server\SyncBuildJob;
use Convoy\Jobs\Server\UpdatePasswordJob;
use Convoy\Jobs\Server\WaitUntilVmIsCreatedJob;
use Convoy\Jobs\Server\WaitUntilVmIsDeletedJob;
use Convoy\Models\PendingDeployment;
use Convoy\Models\Server;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Str;

class ServerBuildDispatchService
{
    public function build(ServerDeploymentData $deployment, bool $force = false): void
    {
        if (! $force && $this->holdIfPaused($deployment, 'build')) {
            return;
        }

        $jobs = $this->getChainedBuildJobs(
            $deployment,
            $deployment->should_create_server ? 'server_created' : null,
        );

        Bus::chain($jobs)
            ->catch(function () use ($deployment) {
                $deployment->server->update(['status' => Status::INSTALL_FAILED->value]);
                \Convoy\Services\Audit\AuditLogger::log(
                    'server.install_failed',
                    "Installation of server \"{$deployment->server->name}\" failed",
                    null,
                    ['actor_type' => 'system', 'actor_name' => 'System', 'subject_type' => 'Server', 'subject_label' => $deployment->server->name, 'server_id' => $deployment->server->id, 'status_code' => 500],
                );
            })
            ->dispatch();

        $deployment->server->update(['status' => Status::INSTALLING->value]);
    }

    /* the delete virtual machine method is typically not used by itself and is accompanied by other logic like server reinstallations, server deletions */
    public function delete(Server $server): void
    {
        $jobs = $this->getChainedDeleteJobs($server);

        Bus::chain($jobs)
            ->dispatch();
    }

    // Reinstalls are never held by a node's "Hold Deployments" toggle - only brand-new deployments are.
    public function rebuild(ServerDeploymentData $deployment, bool $force = false): void
    {
        $jobs = [
            ...$this->getChainedDeleteJobs($deployment->server),
            ...$this->getChainedBuildJobs($deployment, 'server_reinstalled'),
        ];

        Bus::chain($jobs)
            ->catch(function () use ($deployment) {
                $deployment->server->update(['status' => Status::INSTALL_FAILED->value]);
                \Convoy\Services\Audit\AuditLogger::log(
                    'server.install_failed',
                    "Installation of server \"{$deployment->server->name}\" failed",
                    null,
                    ['actor_type' => 'system', 'actor_name' => 'System', 'subject_type' => 'Server', 'subject_label' => $deployment->server->name, 'server_id' => $deployment->server->id, 'status_code' => 500],
                );
            })
            ->dispatch();

        $deployment->server->update(['status' => Status::INSTALLING->value]);
    }

    /**
     * If the server's node has deployments paused, store the deployment and mark
     * the server as "deployment_pending" instead of dispatching the job chain.
     */
    private function holdIfPaused(ServerDeploymentData $deployment, string $type): bool
    {
        $server = $deployment->server;
        $node = \Convoy\Models\Node::find($server->node_id);

        if (! $node || ! $node->deployment_paused) {
            return false;
        }

        // A pending "rebuild" must stay a rebuild if a later "build" is requested for the same server.
        $existing = PendingDeployment::where('server_id', $server->id)->first();
        if ($existing && $existing->type === 'rebuild') {
            $type = 'rebuild';
        }

        PendingDeployment::updateOrCreate(
            ['server_id' => $server->id],
            [
                'type' => $type,
                'template_id' => $deployment->template?->id,
                'account_password' => $deployment->account_password,
                'should_create_server' => $deployment->should_create_server,
                'start_on_completion' => $deployment->start_on_completion,
            ],
        );

        $server->update(['status' => Status::DEPLOYMENT_PENDING->value]);

        \Convoy\Services\Audit\AuditLogger::log(
            'server.deployment_pending',
            "Deployment of server \"{$server->name}\" is pending (deployments paused on node \"{$node->name}\")",
            null,
            ['actor_type' => 'system', 'actor_name' => 'System', 'subject_type' => 'Server', 'subject_label' => $server->name, 'server_id' => $server->id, 'status_code' => 202],
        );

        return true;
    }

    /**
     * Dispatch every pending deployment for a node (oldest first). Returns how many were started.
     */
    public function releasePending(\Convoy\Models\Node $node): int
    {
        $pending = PendingDeployment::with(['server', 'template'])
            ->whereHas('server', fn ($q) => $q->where('node_id', $node->id))
            ->orderBy('id')
            ->get();

        $count = 0;
        foreach ($pending as $item) {
            $server = $item->server;
            $item->delete();

            if (! $server || $server->status !== Status::DEPLOYMENT_PENDING->value) {
                continue;
            }

            $deployment = ServerDeploymentData::from([
                'server' => $server,
                'template' => $item->template,
                'account_password' => $item->account_password,
                'should_create_server' => $item->should_create_server && $item->template !== null,
                'start_on_completion' => $item->start_on_completion,
            ]);

            try {
                if ($item->type === 'rebuild') {
                    $this->rebuild($deployment, true);
                } else {
                    $this->build($deployment, true);
                }
                $count++;
            } catch (\Throwable $e) {
                report($e);
                $server->update(['status' => Status::INSTALL_FAILED->value]);
            }
        }

        return $count;
    }

    private function getChainedBuildJobs(ServerDeploymentData $deployment, ?string $notify = null): array
    {
        // Base jobs: either create a new server or sync an existing one
        $jobs = $deployment->should_create_server
            ? [
                new BuildServerJob($deployment->server->id, $deployment->template->id),
                new WaitUntilVmIsCreatedJob($deployment->server->id),
                new SyncBuildJob($deployment->server->id),
            ]
            : [
                new SyncBuildJob($deployment->server->id),
            ];

        if (Str::contains(Str::lower($deployment->template->name), 'windows')) {
            $jobs = [
                ...$jobs,
                new SendPowerCommandJob($deployment->server->id, PowerAction::START),
                new MonitorStateJob($deployment->server->id, State::RUNNING),
            ];

            if (! empty($deployment->account_password)) {
                $jobs[] = new UpdatePasswordJob($deployment->server->id, $deployment->account_password);
            }
        } else {
            // For non-Windows, update password first if provided
            if (! empty($deployment->account_password)) {
                $jobs[] = new UpdatePasswordJob($deployment->server->id, $deployment->account_password);
            }
            // Then power on if user wants to start on completion
            if ($deployment->start_on_completion) {
                $jobs[] = new SendPowerCommandJob($deployment->server->id, PowerAction::START);
            }
        }

        // Final callback to clear the status
        $jobs[] = function () use ($deployment, $notify) {
            Server::findOrFail($deployment->server->id)->update(['status' => null]);

            \Convoy\Services\Audit\AuditLogger::log(
                'server.install_completed',
                ($notify === 'server_reinstalled' ? 'Reinstall' : 'Installation') . " of server \"{$deployment->server->name}\" completed"
                    . ($deployment->template ? " ({$deployment->template->name})" : ''),
                null,
                ['actor_type' => 'system', 'actor_name' => 'System', 'subject_type' => 'Server', 'subject_label' => $deployment->server->name, 'server_id' => $deployment->server->id, 'status_code' => 200],
            );

            if ($notify) {
                app(\Convoy\Services\Notifications\NotificationMailer::class)->sendServerCredentials(
                    $notify,
                    $deployment->server->id,
                    $deployment->template?->id,
                    $deployment->account_password,
                );
            }
        };

        return $jobs;
    }

    public function getChainedDeleteJobs(Server $server): array
    {
        return [
            new SendPowerCommandJob($server->id, PowerAction::KILL),
            new MonitorStateJob($server->id, State::STOPPED),
            new DeleteServerJob($server->id),
            new WaitUntilVmIsDeletedJob($server->id),
        ];
    }
}

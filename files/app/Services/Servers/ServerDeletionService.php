<?php

namespace Convoy\Services\Servers;

use Convoy\Models\Server;
use Convoy\Enums\Server\Status;
use Illuminate\Support\Facades\Bus;
use Convoy\Jobs\Server\PurgeBackupsJob;
use Convoy\Exceptions\Http\Server\ServerStatusConflictException;

class ServerDeletionService
{
    public function __construct(private ServerBuildDispatchService $buildDispatchService)
    {
    }

    public function handle(Server $server, bool $noPurge = false)
    {
        $this->validateStatus($server);

        $pending = \Convoy\Models\PendingDeployment::where('server_id', $server->id)->first();
        if ($pending) {
            $pending->delete();
            if ($pending->type === 'build' && $pending->should_create_server) {
                $noPurge = true; // the VM was never created on Proxmox
            }
        }

        $server->update(['status' => Status::DELETING->value]);

        $mailer = app(\Convoy\Services\Notifications\NotificationMailer::class);
        $notifyUserId = $server->user_id;
        $notifyVars = [];
        try {
            $notifyVars = $mailer->serverVars($server);
        } catch (\Throwable) {
        }

        if (! $noPurge) {
            Bus::chain([
                new PurgeBackupsJob($server->id),
                ...$this->buildDispatchService->getChainedDeleteJobs($server),
                function () use ($server, $notifyUserId, $notifyVars) {
                    Server::findOrFail($server->id)->delete();

                    \Convoy\Services\Audit\AuditLogger::log(
                        'server.deleted',
                        "Server \"{$server->name}\" was deleted (VM {$server->vmid} removed from Proxmox)",
                        null,
                        ['actor_type' => 'system', 'actor_name' => 'System', 'subject_type' => 'Server', 'subject_label' => $server->name, 'status_code' => 200],
                    );

                    app(\Convoy\Services\Notifications\NotificationMailer::class)->send(
                        'server_deleted',
                        \Convoy\Models\User::find($notifyUserId),
                        $notifyVars,
                    );
                },
            ])
                ->catch(function () use ($server) {
                    $server->update(['status' => Status::DELETION_FAILED->value]);
                    \Convoy\Services\Audit\AuditLogger::log(
                        'server.delete_failed',
                        "Deleting server \"{$server->name}\" failed",
                        null,
                        ['actor_type' => 'system', 'actor_name' => 'System', 'subject_type' => 'Server', 'subject_label' => $server->name, 'status_code' => 500],
                    );
                })
                ->dispatch();

            return;
        }

        $server->delete();

        \Convoy\Services\Audit\AuditLogger::log(
            'server.deleted',
            "Server \"{$server->name}\" was deleted (record only, VM kept on Proxmox)",
            null,
            ['actor_type' => 'system', 'actor_name' => 'System', 'subject_type' => 'Server', 'subject_label' => $server->name, 'status_code' => 200],
        );

        $mailer->send('server_deleted', \Convoy\Models\User::find($notifyUserId), $notifyVars);
    }

    public function validateStatus(Server $server, bool $verifyStatusOnly = false)
    {
        if (
            ! is_null($server->status) && $server->status !== Status::DELETING->value
        ) {
            throw new ServerStatusConflictException($server);
        }

        if (! $verifyStatusOnly) {
            if ($server->backups()->whereNull('completed_at')->exists()) {
                throw new ServerStatusConflictException($server);
            }
        }
    }
}

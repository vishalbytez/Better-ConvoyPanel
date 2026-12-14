<?php

namespace Convoy\Services\Schedules;

use Carbon\Carbon;
use Convoy\Enums\Server\BackupCompressionType;
use Convoy\Enums\Server\BackupMode;
use Convoy\Enums\Server\PowerAction;
use Convoy\Models\Backup;
use Convoy\Models\Server;
use Convoy\Models\ServerSchedule;
use Convoy\Repositories\Proxmox\Server\ProxmoxPowerRepository;
use Convoy\Repositories\Proxmox\Server\ProxmoxServerRepository;
use Convoy\Services\Backups\BackupCreationService;
use Convoy\Services\Backups\BackupDeletionService;
use Cron\CronExpression;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;

class ScheduleService
{
    public const ACTIONS = [
        'backup' => 'Create backup',
        'restart' => 'Restart server',
        'start' => 'Start server',
        'shutdown' => 'Shut down server',
        'stop' => 'Force stop server',
    ];

    /** Schedules may not run more often than this. */
    public const MIN_INTERVAL_MINUTES = 15;

    public function __construct(
        private BackupCreationService $backupCreation,
        private BackupDeletionService $backupDeletion,
        private ProxmoxPowerRepository $power,
        private ProxmoxServerRepository $serverRepository,
    ) {
    }

    /** Throws if the expression is invalid or runs more often than allowed. */
    public static function validateCron(string $cron, string $timezone): void
    {
        if (!CronExpression::isValidExpression($cron)) {
            throw new RuntimeException('Invalid cron expression.');
        }

        $runs = (new CronExpression($cron))->getMultipleRunDates(6, Carbon::now($timezone), false, false, $timezone);
        for ($i = 1; $i < count($runs); $i++) {
            $gap = ($runs[$i]->getTimestamp() - $runs[$i - 1]->getTimestamp()) / 60;
            if ($gap < self::MIN_INTERVAL_MINUTES) {
                throw new RuntimeException('Schedules can run at most once every ' . self::MIN_INTERVAL_MINUTES . ' minutes.');
            }
        }
    }

    public static function nextRun(string $cron, string $timezone, ?Carbon $after = null): Carbon
    {
        $from = ($after ?? Carbon::now())->copy()->setTimezone($timezone);
        $next = (new CronExpression($cron))->getNextRunDate($from, 0, false, $timezone);

        return Carbon::instance($next)->setTimezone(config('app.timezone'));
    }

    /** Whether the server is currently running (null when the state can't be read). */
    public function isRunning(Server $server): ?bool
    {
        try {
            return $this->serverRepository->setServer($server)->getState()->state->value === 'running';
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * Run one task of a schedule.
     *
     * @return array{0: string, 1: string} [status (success|skipped|failed), message]
     */
    public function executeTask(ServerSchedule $schedule, \Convoy\Models\ServerScheduleTask $task): array
    {
        $server = Server::find($schedule->server_id);
        if (!$server) {
            return ['skipped', 'Server no longer exists.'];
        }
        if ($server->status !== null) {
            return ['skipped', "Server is busy ({$server->status})."];
        }

        try {
            return match ($task->action) {
                'backup' => $this->runBackup($schedule, $server, $task->options ?? []),
                'start', 'restart', 'shutdown', 'stop' => $this->runPower($task->action, $server),
                default => ['failed', 'Unknown action.'],
            };
        } catch (Throwable $e) {
            Log::warning("Schedule {$schedule->id} task {$task->id} failed: " . $e->getMessage());

            return ['failed', $this->humanError($e)];
        }
    }

    private function runPower(string $action, Server $server): array
    {
        $state = null;
        try {
            $state = $this->serverRepository->setServer($server)->getState()->state->value ?? null;
        } catch (Throwable) {
        }

        $running = $state === 'running';
        if ($action === 'start' && $running) {
            return ['skipped', 'Server was already running.'];
        }
        if ($action !== 'start' && $state === 'stopped') {
            return ['skipped', 'Server was already off.'];
        }

        $power = match ($action) {
            'start' => PowerAction::START,
            'restart' => PowerAction::RESTART,
            'shutdown' => PowerAction::SHUTDOWN,
            'stop' => PowerAction::KILL,
        };
        $this->power->setServer($server)->send($power);

        return ['success', self::ACTIONS[$action] . ' command sent.'];
    }

    private function runBackup(ServerSchedule $schedule, Server $server, array $options): array
    {
        $keepLast = isset($options['keep_last']) ? max(1, (int) $options['keep_last']) : null;
        $maxAgeDays = isset($options['delete_after_days']) ? max(1, (int) $options['delete_after_days']) : null;
        $limit = $server->backup_limit;

        if ($limit !== null && (int) $limit <= 0) {
            throw new RuntimeException('Backups are not included in this server plan.');
        }

        $deleted = 0;

        // Only backups made by this schedule are ever deleted automatically (never manual or locked ones).
        $own = fn () => Backup::where('server_id', $server->id)
            ->where('schedule_id', $schedule->id)
            ->where('is_locked', false)
            ->whereNotNull('completed_at')
            ->orderBy('created_at')
            ->get();

        if ($maxAgeDays) {
            foreach ($own()->where('created_at', '<', now()->subDays($maxAgeDays)) as $old) {
                $deleted += $this->deleteBackup($old);
            }
        }

        if ($keepLast) {
            $mine = $own();
            $excess = $mine->count() - ($keepLast - 1); // leave room for the new one
            foreach ($mine->take(max(0, $excess)) as $old) {
                $deleted += $this->deleteBackup($old);
            }
        }

        $nonFailed = fn () => Backup::where('server_id', $server->id)
            ->where(fn ($q) => $q->whereNull('completed_at')->orWhere('is_successful', true))
            ->count();

        if ($limit !== null && $nonFailed() >= $limit && ($keepLast || $maxAgeDays)) {
            // Rotate: drop this schedule's oldest backup to make room.
            if ($oldest = $own()->first()) {
                $deleted += $this->deleteBackup($oldest);
            }
        }

        if ($limit !== null && $nonFailed() >= $limit) {
            throw new RuntimeException("Backup limit reached ({$limit}). Delete old backups or set \"Keep last\" so old automatic backups are rotated.");
        }

        $name = mb_substr($schedule->name, 0, 22) . ' ' . Carbon::now($schedule->timezone)->format('d M H:i');
        $backup = $this->backupCreation->create(
            server: $server,
            name: mb_substr($name, 0, 40),
            mode: BackupMode::tryFrom((string) ($options['mode'] ?? '')) ?? BackupMode::SNAPSHOT,
            compressionType: BackupCompressionType::tryFrom((string) ($options['compression'] ?? '')) ?? BackupCompressionType::ZSTD,
            isLocked: false,
        );
        $backup?->forceFill(['schedule_id' => $schedule->id])->save();

        return ['success', 'Backup started' . ($deleted ? ", {$deleted} old backup(s) deleted" : '') . '.'];
    }

    private function deleteBackup(Backup $backup): int
    {
        try {
            $this->backupDeletion->handle($backup);

            return 1;
        } catch (Throwable $e) {
            Log::warning("Schedule could not delete backup {$backup->id}: " . $e->getMessage());

            return 0;
        }
    }

    private function humanError(Throwable $e): string
    {
        $msg = $e->getMessage();
        if ($e instanceof \Convoy\Exceptions\Service\Backup\TooManyBackupsException) {
            $msg = 'Backup limit reached. Set "Keep last" so old automatic backups are rotated.';
        }
        if (preg_match('/"message":"([^"]+)"/', $msg, $m)) {
            $msg = stripcslashes($m[1]);
        }

        return mb_substr(trim($msg) ?: 'Unknown error', 0, 480);
    }
}

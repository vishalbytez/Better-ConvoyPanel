<?php

namespace Convoy\Jobs\Schedules;

use Convoy\Models\ServerSchedule;
use Convoy\Services\Audit\AuditLogger;
use Convoy\Services\Notifications\NotificationMailer;
use Convoy\Services\Schedules\ScheduleService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Throwable;

/** Runs one task of a schedule, then queues the next one after its time offset. */
class RunScheduleTaskJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public int $timeout = 180;

    public function __construct(
        public int $scheduleId,
        public int $sequenceId,
        public bool $manual = false,
        public bool $hadFailure = false,
        public array $messages = [],
    ) {
    }

    public function handle(ScheduleService $service): void
    {
        $schedule = ServerSchedule::with(['server', 'tasks'])->find($this->scheduleId);
        if (!$schedule || !$schedule->server) {
            return;
        }

        $task = $schedule->tasks->firstWhere('sequence_id', $this->sequenceId);
        if (!$task) {
            self::finish($schedule, $this->hadFailure ? 'failed' : 'success', implode(' ', $this->messages) ?: 'Done.', $this->manual);

            return;
        }

        [$status, $message] = $service->executeTask($schedule, $task);
        $label = ScheduleService::ACTIONS[$task->action] ?? $task->action;

        AuditLogger::log(
            'schedule.task_executed',
            "Schedule \"{$schedule->name}\" task #{$task->sequence_id} ({$label}): {$message}",
            null,
            [
                'actor_type' => 'system',
                'actor_name' => 'Schedule',
                'subject_type' => 'Server',
                'subject_label' => $schedule->server->name,
                'server_id' => $schedule->server_id,
                'status_code' => $status === 'failed' ? 500 : 200,
                'method' => 'CRON',
                'path' => "schedule/{$schedule->id}/task/{$task->id}",
            ],
        );

        $messages = [...$this->messages, "#{$task->sequence_id} {$label}: {$message}"];
        $failed = $status === 'failed';

        if ($failed && !$task->continue_on_failure) {
            self::finish($schedule, 'failed', implode(' ', $messages), $this->manual, $label, $message);

            return;
        }

        $next = $schedule->tasks->first(fn ($t) => $t->sequence_id > $task->sequence_id);
        if ($next) {
            self::dispatch($schedule->id, $next->sequence_id, $this->manual, $this->hadFailure || $failed, $messages)
                ->delay(now()->addSeconds($next->time_offset));

            return;
        }

        self::finish($schedule, ($this->hadFailure || $failed) ? 'failed' : 'success', implode(' ', $messages), $this->manual, $failed ? $label : null, $failed ? $message : null);
    }

    public function failed(Throwable $e): void
    {
        if ($schedule = ServerSchedule::find($this->scheduleId)) {
            self::finish($schedule, 'failed', 'Task crashed: ' . mb_substr($e->getMessage(), 0, 300), $this->manual);
        }
    }

    public static function finish(ServerSchedule $schedule, string $status, string $message, bool $manual, ?string $failedLabel = null, ?string $failedMessage = null): void
    {
        $previous = $schedule->last_status;

        $schedule->forceFill([
            'is_processing' => false,
            'last_run_at' => now(),
            'last_status' => $status,
            'last_message' => mb_substr($message, 0, 500),
        ])->save();

        // Email only when a schedule starts failing (or a manual run fails).
        if ($status === 'failed' && ($previous !== 'failed' || $manual) && $schedule->server) {
            app(NotificationMailer::class)->sendForServer('schedule_failed', $schedule->server, [
                'schedule_name' => $schedule->name,
                'schedule_action' => $failedLabel ?? 'Scheduled task',
                'error' => $failedMessage ?? $message,
            ]);
        }
    }
}

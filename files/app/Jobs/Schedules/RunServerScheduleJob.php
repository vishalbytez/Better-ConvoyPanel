<?php

namespace Convoy\Jobs\Schedules;

use Convoy\Models\ServerSchedule;
use Convoy\Services\Schedules\ScheduleService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/** Starts a schedule run: checks conditions, then queues its first task. */
class RunServerScheduleJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public int $timeout = 60;

    public function __construct(public int $scheduleId, public bool $manual = false)
    {
    }

    public function handle(ScheduleService $service): void
    {
        $schedule = ServerSchedule::with(['server', 'tasks'])->find($this->scheduleId);
        if (!$schedule || !$schedule->server) {
            return;
        }

        // A run still in progress (stale after 1 hour) is not started twice.
        if ($schedule->is_processing && $schedule->updated_at?->gt(now()->subHour())) {
            return;
        }

        $first = $schedule->tasks->first();
        if (!$first) {
            RunScheduleTaskJob::finish($schedule, 'skipped', 'This schedule has no tasks.', $this->manual);

            return;
        }

        if ($schedule->only_when_online && $service->isRunning($schedule->server) !== true) {
            RunScheduleTaskJob::finish($schedule, 'skipped', 'Server was offline (schedule runs only when online).', $this->manual);

            return;
        }

        $schedule->forceFill(['is_processing' => true])->save();

        RunScheduleTaskJob::dispatch($schedule->id, $first->sequence_id, $this->manual)
            ->delay(now()->addSeconds($first->time_offset));
    }
}

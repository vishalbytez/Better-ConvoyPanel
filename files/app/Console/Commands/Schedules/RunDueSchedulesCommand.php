<?php

namespace Convoy\Console\Commands\Schedules;

use Convoy\Jobs\Schedules\RunServerScheduleJob;
use Convoy\Models\ServerSchedule;
use Convoy\Services\Schedules\ScheduleService;
use Illuminate\Console\Command;
use Throwable;

class RunDueSchedulesCommand extends Command
{
    protected $signature = 'c:schedules:run';

    protected $description = 'Queue customer server schedules (automatic backups, reboots, ...) that are due.';

    public function handle(): int
    {
        $count = 0;

        // Release runs that got stuck (worker restart, crash) so the schedule keeps working.
        ServerSchedule::where('is_processing', true)
            ->where('updated_at', '<', now()->subHour())
            ->update(['is_processing' => false]);

        ServerSchedule::where('is_active', true)
            ->whereNotNull('next_run_at')
            ->where('next_run_at', '<=', now())
            ->orderBy('next_run_at')
            ->limit(500)
            ->get()
            ->each(function (ServerSchedule $schedule) use (&$count) {
                try {
                    // Move next_run_at forward first so a slow queue never runs it twice.
                    $schedule->forceFill([
                        'next_run_at' => ScheduleService::nextRun($schedule->cron, $schedule->timezone),
                    ])->save();
                } catch (Throwable $e) {
                    $schedule->forceFill(['is_active' => false, 'last_status' => 'failed', 'last_message' => 'Invalid timing, schedule disabled.'])->save();

                    return;
                }

                RunServerScheduleJob::dispatch($schedule->id);
                $count++;
            });

        if ($count) {
            $this->info("Queued {$count} schedule(s).");
        }

        return self::SUCCESS;
    }
}

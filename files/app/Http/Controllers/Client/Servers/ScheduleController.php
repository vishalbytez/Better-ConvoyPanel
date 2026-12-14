<?php

namespace Convoy\Http\Controllers\Client\Servers;

use Convoy\Http\Controllers\ApiController;
use Convoy\Jobs\Schedules\RunServerScheduleJob;
use Convoy\Models\Server;
use Convoy\Models\ServerSchedule;
use Convoy\Models\ServerScheduleTask;
use Convoy\Services\Schedules\ScheduleService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Throwable;

/**
 * Pterodactyl-style schedules: a cron expression (5 fields) plus an ordered
 * list of tasks, each run a number of seconds after the previous one.
 */
class ScheduleController extends ApiController
{
    private const MAX_SCHEDULES = 10;

    private const MAX_TASKS = 10;

    public function index(Server $server): JsonResponse
    {
        return new JsonResponse([
            'data' => ServerSchedule::with('tasks')->where('server_id', $server->id)->orderBy('id')->get()
                ->map(fn ($s) => $this->present($s)),
            'meta' => [
                'actions' => ScheduleService::ACTIONS,
                'max' => self::MAX_SCHEDULES,
                'max_tasks' => self::MAX_TASKS,
                'backup_limit' => $server->backup_limit,
            ],
        ]);
    }

    public function store(Request $request, Server $server): JsonResponse
    {
        if (ServerSchedule::where('server_id', $server->id)->count() >= self::MAX_SCHEDULES) {
            throw ValidationException::withMessages(['name' => 'A server can have at most ' . self::MAX_SCHEDULES . ' schedules.']);
        }

        $schedule = ServerSchedule::create($this->validatedSchedule($request) + [
            'server_id' => $server->id,
            'created_by' => $request->user()->id,
        ]);

        return new JsonResponse(['data' => $this->present($schedule->load('tasks'))], 201);
    }

    public function update(Request $request, Server $server, int $schedule): JsonResponse
    {
        $model = ServerSchedule::where('server_id', $server->id)->findOrFail($schedule);
        $model->update($this->validatedSchedule($request));

        return new JsonResponse(['data' => $this->present($model->fresh('tasks'))]);
    }

    public function destroy(Server $server, int $schedule): JsonResponse
    {
        ServerSchedule::where('server_id', $server->id)->findOrFail($schedule)->delete();

        return new JsonResponse([], 204);
    }

    public function run(Server $server, int $schedule): JsonResponse
    {
        $model = ServerSchedule::with('tasks')->where('server_id', $server->id)->findOrFail($schedule);

        if ($model->tasks->isEmpty()) {
            throw ValidationException::withMessages(['schedule' => 'Add at least one task before running this schedule.']);
        }
        if ($model->is_processing) {
            throw ValidationException::withMessages(['schedule' => 'This schedule is already running.']);
        }

        $key = "schedule-run:{$model->id}";
        if (RateLimiter::tooManyAttempts($key, 1)) {
            throw ValidationException::withMessages(['schedule' => 'This schedule was just run. Please wait a minute.']);
        }
        RateLimiter::hit($key, 60);

        RunServerScheduleJob::dispatch($model->id, true);

        return new JsonResponse([], 202);
    }

    public function storeTask(Request $request, Server $server, int $schedule): JsonResponse
    {
        $model = ServerSchedule::where('server_id', $server->id)->findOrFail($schedule);

        if ($model->tasks()->count() >= self::MAX_TASKS) {
            throw ValidationException::withMessages(['action' => 'A schedule can have at most ' . self::MAX_TASKS . ' tasks.']);
        }

        $data = $this->validatedTask($request, $server);
        $task = $model->tasks()->create($data + [
            'sequence_id' => ((int) $model->tasks()->max('sequence_id')) + 1,
        ]);

        return new JsonResponse(['data' => $this->presentTask($task)], 201);
    }

    public function updateTask(Request $request, Server $server, int $schedule, int $task): JsonResponse
    {
        $model = ServerSchedule::where('server_id', $server->id)->findOrFail($schedule);
        $taskModel = $model->tasks()->findOrFail($task);
        $taskModel->update($this->validatedTask($request, $server));

        return new JsonResponse(['data' => $this->presentTask($taskModel->fresh())]);
    }

    public function destroyTask(Server $server, int $schedule, int $task): JsonResponse
    {
        $model = ServerSchedule::where('server_id', $server->id)->findOrFail($schedule);

        DB::transaction(function () use ($model, $task) {
            $taskModel = $model->tasks()->findOrFail($task);
            $removed = $taskModel->sequence_id;
            $taskModel->delete();
            // Keep sequence ids contiguous (1, 2, 3, ...).
            ServerScheduleTask::where('schedule_id', $model->id)
                ->where('sequence_id', '>', $removed)
                ->decrement('sequence_id');
        });

        return new JsonResponse([], 204);
    }

    private function validatedSchedule(Request $request): array
    {
        $field = ['required', 'string', 'max:40', 'regex:/^[0-9*,\/\-]+$/'];
        $v = $request->validate([
            'name' => ['required', 'string', 'max:64'],
            'minute' => $field,
            'hour' => $field,
            'day_of_month' => $field,
            'month' => $field,
            'day_of_week' => $field,
            'timezone' => ['required', 'timezone:all'],
            'is_active' => ['boolean'],
            'only_when_online' => ['boolean'],
        ], [
            '*.regex' => 'Cron fields may only contain numbers, *, commas, dashes and slashes.',
        ]);

        $cron = implode(' ', [$v['minute'], $v['hour'], $v['day_of_month'], $v['month'], $v['day_of_week']]);

        try {
            ScheduleService::validateCron($cron, $v['timezone']);
        } catch (Throwable $e) {
            throw ValidationException::withMessages(['minute' => $e->getMessage()]);
        }

        $active = $request->has('is_active') ? (bool) $v['is_active'] : true;

        return [
            'name' => $v['name'],
            'cron' => $cron,
            'frequency' => 'custom',
            'timezone' => $v['timezone'],
            'only_when_online' => (bool) ($v['only_when_online'] ?? false),
            'is_active' => $active,
            'next_run_at' => $active ? ScheduleService::nextRun($cron, $v['timezone']) : null,
        ];
    }

    private function validatedTask(Request $request, Server $server): array
    {
        $v = $request->validate([
            'action' => ['required', Rule::in(array_keys(ScheduleService::ACTIONS))],
            'time_offset' => ['required', 'integer', 'between:0,900'],
            'continue_on_failure' => ['boolean'],
            'options' => ['nullable', 'array'],
            'options.mode' => ['nullable', 'in:snapshot,suspend,kill'],
            'options.compression' => ['nullable', 'in:none,lzo,gzip,zstd'],
            'options.keep_last' => ['nullable', 'integer', 'between:1,100'],
            'options.delete_after_days' => ['nullable', 'integer', 'between:1,365'],
        ]);

        $options = null;
        if ($v['action'] === 'backup') {
            if ($server->backup_limit !== null && (int) $server->backup_limit <= 0) {
                throw ValidationException::withMessages(['action' => 'Backups are not included in this server plan.']);
            }
            $o = $v['options'] ?? [];
            $options = [
                'mode' => $o['mode'] ?? 'snapshot',
                'compression' => $o['compression'] ?? 'zstd',
                'keep_last' => isset($o['keep_last']) ? (int) $o['keep_last'] : null,
                'delete_after_days' => isset($o['delete_after_days']) ? (int) $o['delete_after_days'] : null,
            ];
        }

        return [
            'action' => $v['action'],
            'time_offset' => (int) $v['time_offset'],
            'continue_on_failure' => (bool) ($v['continue_on_failure'] ?? false),
            'options' => $options,
        ];
    }

    private function present(ServerSchedule $s): array
    {
        $parts = array_pad(explode(' ', (string) $s->cron), 5, '*');

        return [
            'id' => $s->id,
            'name' => $s->name,
            'cron' => [
                'minute' => $parts[0],
                'hour' => $parts[1],
                'day_of_month' => $parts[2],
                'month' => $parts[3],
                'day_of_week' => $parts[4],
            ],
            'timezone' => $s->timezone,
            'is_active' => $s->is_active,
            'is_processing' => $s->is_processing,
            'only_when_online' => $s->only_when_online,
            'next_run_at' => $s->next_run_at?->toIso8601String(),
            'last_run_at' => $s->last_run_at?->toIso8601String(),
            'last_status' => $s->last_status,
            'last_message' => $s->last_message,
            'tasks' => $s->tasks->map(fn ($t) => $this->presentTask($t))->values(),
        ];
    }

    private function presentTask(ServerScheduleTask $t): array
    {
        return [
            'id' => $t->id,
            'sequence_id' => $t->sequence_id,
            'action' => $t->action,
            'action_label' => ScheduleService::ACTIONS[$t->action] ?? $t->action,
            'time_offset' => $t->time_offset,
            'continue_on_failure' => $t->continue_on_failure,
            'options' => $t->options,
        ];
    }
}

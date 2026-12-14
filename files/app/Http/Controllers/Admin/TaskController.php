<?php

namespace Convoy\Http\Controllers\Admin;

use Convoy\Http\Controllers\ApiController;
use Convoy\Models\Server;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Horizon\Contracts\JobRepository;
use Laravel\Horizon\Contracts\MasterSupervisorRepository;

class TaskController extends ApiController
{
    public function index(Request $request): JsonResponse
    {
        $perPage = min(max((int) $request->query('per_page', 20), 1), 50);
        $page = max((int) $request->query('page', 1), 1);
        $search = trim((string) $request->query('search', ''));

        $failedQuery = DB::table('failed_jobs')->orderByDesc('id');
        if ($search !== '') {
            $failedQuery->where(function ($q) use ($search) {
                $q->where('payload', 'like', "%{$search}%")
                    ->orWhere('exception', 'like', "%{$search}%")
                    ->orWhere('uuid', 'like', "%{$search}%");
            });
        }

        $failedTotal = (clone $failedQuery)->count();
        $failedRows = $failedQuery
            ->offset(($page - 1) * $perPage)
            ->limit($perPage)
            ->get()
            ->map(function ($row) {
                $payload = json_decode($row->payload, true) ?: [];
                $displayName = $payload['displayName'] ?? ($payload['job'] ?? 'Unknown Job');
                $parts = explode('\\', $displayName);
                $shortName = end($parts) ?: $displayName;
                $firstLine = strtok(trim((string) $row->exception), "\n") ?: 'Job failed';

                return [
                    'id' => $row->id,
                    'uuid' => $row->uuid,
                    'queue' => $row->queue,
                    'connection' => $row->connection,
                    'display_name' => $displayName,
                    'short_name' => $shortName,
                    'error_summary' => Str::limit($firstLine, 180),
                    'exception' => $row->exception,
                    'payload' => $payload,
                    'failed_at' => $row->failed_at,
                ];
            })
            ->values();

        $horizonActive = false;
        $horizonPendingCount = 0;
        $horizonFailedCount = 0;
        $horizonRecent = collect();

        try {
            $masters = app(MasterSupervisorRepository::class)->all();
            $horizonActive = count($masters) > 0;
            $jobs = app(JobRepository::class);
            $horizonPendingCount = (int) $jobs->countPending();
            $horizonFailedCount = (int) $jobs->countFailed();

            $pending = collect($jobs->getPending());
            $recent = collect($jobs->getRecent());

            $horizonRecent = $pending
                ->merge($recent)
                ->unique('id')
                ->take(40)
                ->map(function ($job) {
                    $name = $job->name ?? 'Unknown Job';
                    $parts = explode('\\', $name);
                    $shortName = end($parts) ?: $name;

                    return [
                        'id' => $job->id,
                        'name' => $name,
                        'short_name' => $shortName,
                        'status' => $job->status ?? 'unknown',
                        'queue' => $job->queue ?? 'default',
                        'created_at' => isset($job->created_at) ? date('Y-m-d H:i:s', (int) $job->created_at) : null,
                        'completed_at' => isset($job->completed_at) ? date('Y-m-d H:i:s', (int) $job->completed_at) : null,
                        'failed_at' => isset($job->failed_at) ? date('Y-m-d H:i:s', (int) $job->failed_at) : null,
                        'exception' => isset($job->exception) ? Str::limit((string) $job->exception, 220) : null,
                    ];
                })
                ->values();
        } catch (\Throwable) {
            // Horizon metrics unavailable; still return DB failed_jobs & server states
        }

        $serverTasks = Server::with(['user:id,name,email', 'node:id,name'])
            ->whereNotNull('status')
            ->orderByDesc('updated_at')
            ->get()
            ->map(fn (Server $s) => [
                'id' => $s->uuid_short,
                'uuid' => $s->uuid,
                'internal_id' => $s->id,
                'name' => $s->name,
                'hostname' => $s->hostname,
                'vmid' => $s->vmid,
                'status' => $s->status,
                'updated_at' => $s->updated_at?->toIso8601String(),
                'user' => $s->user ? [
                    'id' => $s->user->id,
                    'name' => $s->user->name,
                    'email' => $s->user->email,
                ] : null,
                'node' => $s->node ? [
                    'id' => $s->node->id,
                    'name' => $s->node->name,
                ] : null,
            ])
            ->values();

        return new JsonResponse([
            'data' => [
                'summary' => [
                    'failed_total' => DB::table('failed_jobs')->count(),
                    'horizon_active' => $horizonActive,
                    'horizon_pending' => $horizonPendingCount,
                    'horizon_failed' => $horizonFailedCount,
                    'horizon_recent' => $horizonRecent->count(),
                    'server_tasks' => $serverTasks->count(),
                ],
                'failed_jobs' => [
                    'items' => $failedRows,
                    'pagination' => [
                        'total' => $failedTotal,
                        'per_page' => $perPage,
                        'current_page' => $page,
                        'total_pages' => max(1, (int) ceil($failedTotal / $perPage)),
                    ],
                ],
                'horizon_jobs' => $horizonRecent,
                'server_tasks' => $serverTasks,
            ],
        ]);
    }

    public function retry(string $uuid): JsonResponse
    {
        $exists = DB::table('failed_jobs')->where('uuid', $uuid)->exists();
        if (!$exists) {
            return new JsonResponse(['message' => 'Failed job not found.'], 404);
        }

        Artisan::call('queue:retry', ['id' => [$uuid]]);

        return new JsonResponse(['data' => ['retried' => $uuid]]);
    }

    public function retryLatest(Request $request): JsonResponse
    {
        $limit = min(max((int) $request->input('limit', 25), 1), 100);
        $uuids = DB::table('failed_jobs')
            ->orderByDesc('id')
            ->limit($limit)
            ->pluck('uuid')
            ->all();

        if (!empty($uuids)) {
            Artisan::call('queue:retry', ['id' => $uuids]);
        }

        return new JsonResponse(['data' => ['count' => count($uuids)]]);
    }

    public function forget(string $uuid): JsonResponse
    {
        Artisan::call('queue:forget', ['id' => $uuid]);

        return new JsonResponse(['data' => ['deleted' => $uuid]]);
    }

    public function flush(): JsonResponse
    {
        Artisan::call('queue:flush');

        return new JsonResponse(['data' => ['flushed' => true]]);
    }

    public function clearServerStatus(Server $server): JsonResponse
    {
        $server->update(['status' => null]);

        return new JsonResponse(['data' => ['id' => $server->uuid_short, 'status' => null]]);
    }
}

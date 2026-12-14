<?php

namespace Convoy\Http\Controllers\Client\Servers;

use Convoy\Http\Controllers\ApiController;
use Convoy\Models\AuditLog;
use Convoy\Models\Server;
use Convoy\Models\ServerSubuser;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Customer-facing activity log for one server. Staff (admin / API) actions
 * are not shown here; they are only visible in the admin audit log.
 */
class ServerActivityController extends ApiController
{
    public function index(Request $request, Server $server): JsonResponse
    {
        $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        $query = AuditLog::where('server_id', $server->id)
            // Staff actions (admins, impersonation, API tokens) are internal: only shown in the admin audit log.
            ->whereNotIn('actor_type', ['admin', 'api'])
            ->orderByDesc('id');

        if ($search = trim((string) $request->input('search'))) {
            $query->where(function ($q) use ($search) {
                $q->where('description', 'like', "%{$search}%")
                    ->orWhere('actor_email', 'like', "%{$search}%")
                    ->orWhere('actor_name', 'like', "%{$search}%")
                    ->orWhere('ip', 'like', "%{$search}%");
            });
        }

        $page = $query->paginate(25);
        $subuserIds = ServerSubuser::where('server_id', $server->id)->pluck('user_id')->all();

        $items = collect($page->items())->map(function (AuditLog $log) use ($server, $subuserIds) {
            $role = match (true) {
                in_array($log->actor_type, ['admin', 'api'], true) => 'staff',
                $log->actor_type === 'system' => 'system',
                $log->user_id === $server->user_id => 'owner',
                in_array($log->user_id, $subuserIds, true) => 'subuser',
                default => 'user',
            };
            $hidden = in_array($role, ['staff', 'system'], true);

            return [
                'id' => $log->id,
                'created_at' => $log->created_at?->toIso8601String(),
                'description' => $this->clean($log->description),
                'action' => $log->action,
                'role' => $role,
                'actor' => match ($role) {
                    'staff' => 'Support team',
                    'system' => $log->actor_name === 'Schedule' ? 'Schedule' : 'System',
                    default => $log->actor_name ?: $log->actor_email,
                },
                'actor_email' => $hidden ? null : $log->actor_email,
                'ip' => $hidden ? null : $log->ip,
                'failed' => $log->status_code !== null && $log->status_code >= 400,
            ];
        });

        return new JsonResponse([
            'data' => $items,
            'meta' => [
                'total' => $page->total(),
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
            ],
        ]);
    }

    /** Drop internal notes (e.g. impersonation details) from staff descriptions. */
    private function clean(string $description): string
    {
        return preg_replace('/\s*\(while impersonating[^)]*\)$/', '', $description);
    }
}

<?php

namespace Convoy\Http\Controllers\Admin;

use Convoy\Http\Controllers\ApiController;
use Convoy\Models\AuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AuditLogController extends ApiController
{
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
            'search' => ['nullable', 'string', 'max:191'],
            'user_id' => ['nullable', 'integer'],
            'actor_type' => ['nullable', 'in:admin,user,api,system'],
            'result' => ['nullable', 'in:success,failed'],
        ]);

        $query = AuditLog::query()->orderByDesc('id');

        if ($search = trim((string) ($validated['search'] ?? ''))) {
            $query->where(function ($q) use ($search) {
                $like = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $search) . '%';
                $q->where('description', 'like', $like)
                    ->orWhere('action', 'like', $like)
                    ->orWhere('actor_name', 'like', $like)
                    ->orWhere('actor_email', 'like', $like)
                    ->orWhere('subject_label', 'like', $like)
                    ->orWhere('ip', 'like', $like);
            });
        }
        if (!empty($validated['user_id'])) {
            $query->where('user_id', $validated['user_id']);
        }
        if (!empty($validated['actor_type'])) {
            $query->where('actor_type', $validated['actor_type']);
        }
        if (($validated['result'] ?? null) === 'success') {
            $query->where(fn ($q) => $q->whereNull('status_code')->orWhere('status_code', '<', 400));
        } elseif (($validated['result'] ?? null) === 'failed') {
            $query->where('status_code', '>=', 400);
        }

        $page = $query->paginate($validated['per_page'] ?? 25);

        $admins = AuditLog::query()
            ->whereNotNull('user_id')
            ->selectRaw('user_id, MAX(actor_name) as name, MAX(actor_email) as email, COUNT(*) as total')
            ->groupBy('user_id')
            ->orderByDesc('total')
            ->limit(100)
            ->get();

        return new JsonResponse([
            'data' => collect($page->items())->map(fn (AuditLog $log) => [
                'id' => $log->id,
                'user_id' => $log->user_id,
                'actor_type' => $log->actor_type,
                'actor_name' => $log->actor_name,
                'actor_email' => $log->actor_email,
                'action' => $log->action,
                'description' => $log->description,
                'method' => $log->method,
                'path' => $log->path,
                'subject_type' => $log->subject_type,
                'subject_label' => $log->subject_label,
                'status_code' => $log->status_code,
                'ip' => $log->ip,
                'user_agent' => $log->user_agent,
                'properties' => $log->properties,
                'created_at' => $log->created_at?->toIso8601String(),
            ])->all(),
            'admins' => $admins->map(fn ($a) => [
                'id' => (int) $a->user_id,
                'name' => $a->name,
                'email' => $a->email,
                'total' => (int) $a->total,
            ])->all(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
        ]);
    }
}

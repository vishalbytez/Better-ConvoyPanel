<?php

namespace Convoy\Http\Controllers\Admin;

use Convoy\Http\Controllers\ApiController;
use Convoy\Models\EmailLog;
use Convoy\Services\Notifications\NotificationMailer;
use Convoy\Services\Notifications\TemplateRegistry;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

class EmailLogController extends ApiController
{
    public function __construct(private NotificationMailer $mailer)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
            'search' => ['nullable', 'string', 'max:191'],
            'status' => ['nullable', 'in:queued,sent,failed'],
            'template' => ['nullable', 'string', 'max:64'],
        ]);

        $query = EmailLog::query()->orderByDesc('id');

        if ($search = trim((string) ($validated['search'] ?? ''))) {
            $like = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $search) . '%';
            $query->where(fn ($q) => $q->where('to_email', 'like', $like)
                ->orWhere('to_name', 'like', $like)
                ->orWhere('subject', 'like', $like));
        }
        if (!empty($validated['status'])) {
            $query->where('status', $validated['status']);
        }
        if (!empty($validated['template'])) {
            $query->where('template_key', $validated['template']);
        }

        $page = $query->paginate($validated['per_page'] ?? 25, ['id', 'user_id', 'to_email', 'to_name', 'template_key', 'subject', 'status', 'error', 'attempts', 'sent_at', 'created_at']);

        $counts = EmailLog::query()->selectRaw('status, COUNT(*) as c')->groupBy('status')->pluck('c', 'status');
        $names = collect(TemplateRegistry::all())->map(fn ($t) => $t['name']);

        return new JsonResponse([
            'data' => collect($page->items())->map(fn (EmailLog $log) => [
                'id' => $log->id,
                'user_id' => $log->user_id,
                'to_email' => $log->to_email,
                'to_name' => $log->to_name,
                'template_key' => $log->template_key,
                'template_name' => $names[$log->template_key] ?? $log->template_key,
                'subject' => $log->subject,
                'status' => $log->status,
                'error' => $log->error,
                'attempts' => $log->attempts,
                'sent_at' => $log->sent_at?->toIso8601String(),
                'created_at' => $log->created_at?->toIso8601String(),
            ])->all(),
            'summary' => [
                'sent' => (int) ($counts['sent'] ?? 0),
                'queued' => (int) ($counts['queued'] ?? 0),
                'failed' => (int) ($counts['failed'] ?? 0),
            ],
            'templates' => $names->map(fn ($name, $key) => ['key' => $key, 'name' => $name])->values()->all(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
        ]);
    }

    public function show(EmailLog $emailLog): JsonResponse
    {
        try {
            $html = $this->mailer->renderHtml($emailLog->body);
        } catch (Throwable $e) {
            $html = '<pre>' . e($emailLog->body) . '</pre>';
        }

        return new JsonResponse([
            'data' => [
                'id' => $emailLog->id,
                'subject' => $emailLog->subject,
                'to_email' => $emailLog->to_email,
                'status' => $emailLog->status,
                'error' => $emailLog->error,
                'html' => $html,
            ],
        ]);
    }
}

<?php

namespace Convoy\Services\Audit;

use Convoy\Models\AuditLog;
use Convoy\Models\User;
use Convoy\Services\Notifications\NotificationMailer;
use Illuminate\Support\Facades\Log;
use Throwable;

class AuditLogger
{
    /**
     * Write an audit entry. Never throws.
     */
    public static function log(
        string $action,
        string $description,
        ?User $actor = null,
        array $extra = [],
    ): void {
        try {
            $request = request();

            AuditLog::create([
                'user_id' => $actor?->id,
                'server_id' => $extra['server_id'] ?? null,
                'actor_type' => $extra['actor_type'] ?? ($actor ? 'admin' : 'system'),
                'actor_name' => $extra['actor_name'] ?? $actor?->name,
                'actor_email' => $extra['actor_email'] ?? $actor?->email,
                'action' => mb_substr($action, 0, 100),
                'description' => mb_substr($description, 0, 500),
                'method' => $extra['method'] ?? $request?->method(),
                'path' => isset($extra['path']) ? mb_substr($extra['path'], 0, 500) : ($request ? mb_substr('/' . ltrim($request->path(), '/'), 0, 500) : null),
                'subject_type' => $extra['subject_type'] ?? null,
                'subject_label' => isset($extra['subject_label']) ? mb_substr((string) $extra['subject_label'], 0, 255) : null,
                'status_code' => $extra['status_code'] ?? null,
                'ip' => $request ? NotificationMailer::clientIp() : null,
                'user_agent' => $request ? mb_substr((string) $request->userAgent(), 0, 500) : null,
                'properties' => $extra['properties'] ?? null,
            ]);
        } catch (Throwable $e) {
            Log::warning('Failed to write audit log: ' . $e->getMessage());
        }
    }

    /** Remove secrets from request input before storing it. */
    public static function sanitize(array $input, int $depth = 0): array
    {
        $clean = [];
        foreach ($input as $key => $value) {
            if (is_string($key) && preg_match('/pass|secret|token|private|ssh_keys|api_key|^key$|cookie|authorization|^content$|^chunk$|^file$/i', $key)) {
                $clean[$key] = '[redacted]';
                continue;
            }
            if (is_array($value)) {
                $clean[$key] = $depth > 3 ? '[…]' : self::sanitize($value, $depth + 1);
            } elseif (is_string($value) && mb_strlen($value) > 500) {
                $clean[$key] = mb_substr($value, 0, 500) . '…';
            } else {
                $clean[$key] = $value;
            }
        }

        return $clean;
    }
}

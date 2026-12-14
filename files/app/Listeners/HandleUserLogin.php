<?php

namespace Convoy\Listeners;

use Convoy\Models\User;
use Convoy\Services\Audit\AuditLogger;
use Convoy\Services\Notifications\NotificationMailer;
use Illuminate\Auth\Events\Login;
use Throwable;

class HandleUserLogin
{
    public function __construct(private NotificationMailer $mailer)
    {
    }

    public function handle(Login $event): void
    {
        try {
            $user = $event->user;
            if (!$user instanceof User) {
                return;
            }

            $request = request();
            // Admin impersonation switches accounts with Auth::login(); not a real login.
            if ($request && (str_contains($request->path(), 'impersonate') || ($request->hasSession() && $request->session()->has('impersonator_id')))) {
                return;
            }

            // Only real logins (password form / SSO link), not silent "remember me" re-auth.
            $path = trim((string) $request?->path(), '/');
            if ($request && !in_array($path, ['login', 'authenticate', 'auth/authenticate', 'two-factor-challenge'], true)) {
                return;
            }

            $ip = NotificationMailer::clientIp();
            $device = NotificationMailer::device($request?->userAgent());

            $this->mailer->send('login', $user, [
                'ip' => $ip,
                'device' => $device,
            ]);

            AuditLogger::log('auth.login', "Logged in to the control panel ({$device})", $user, [
                'actor_type' => $user->root_admin ? 'admin' : 'user',
                'status_code' => 200,
            ]);
        } catch (Throwable) {
            // never block a login because of notifications
        }
    }
}

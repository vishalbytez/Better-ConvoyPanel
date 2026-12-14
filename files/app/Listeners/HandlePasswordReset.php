<?php

namespace Convoy\Listeners;

use Convoy\Models\User;
use Convoy\Services\Audit\AuditLogger;
use Convoy\Services\Notifications\NotificationMailer;
use Illuminate\Auth\Events\PasswordReset;
use Throwable;

class HandlePasswordReset
{
    public function __construct(private NotificationMailer $mailer)
    {
    }

    public function handle(PasswordReset $event): void
    {
        try {
            $user = $event->user;
            if (!$user instanceof User) {
                return;
            }

            // Revoke API tokens so a leaked token can't outlive the old password.
            $user->tokens()->delete();

            $this->mailer->send('account_password_changed', $user, [
                'ip' => NotificationMailer::clientIp(),
            ]);

            AuditLogger::log('auth.password_reset', 'Reset account password using an emailed reset link', $user, [
                'actor_type' => $user->root_admin ? 'admin' : 'user',
                'status_code' => 200,
            ]);
        } catch (Throwable) {
        }
    }
}

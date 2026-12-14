<?php

namespace Convoy\Jobs;

use Convoy\Mail\TemplateMail;
use Convoy\Models\EmailLog;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\Mail;
use Throwable;

class SendTemplateEmailJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public const MAX_ATTEMPTS = 3;

    public int $tries = self::MAX_ATTEMPTS;

    public int $timeout = 60;

    public function __construct(public int $emailLogId, public string $subject, public string $body)
    {
    }

    public function handle(): void
    {
        $log = EmailLog::find($this->emailLogId);
        if (!$log || $log->status === 'sent') {
            return;
        }

        $log->update(['attempts' => $log->attempts + 1]);

        try {
            Mail::to($log->to_email, $log->to_name)->send(new TemplateMail($this->subject, $this->body));

            $log->update(['status' => 'sent', 'error' => null, 'sent_at' => now()]);
        } catch (Throwable $e) {
            $log->update(['error' => mb_substr($e->getMessage(), 0, 2000)]);

            if ($this->attempts() < self::MAX_ATTEMPTS) {
                $log->update(['status' => 'queued']);
                $this->release(60);

                return;
            }

            // Final attempt: record the failure without filling failed_jobs.
            $log->update(['status' => 'failed']);
        }
    }
}

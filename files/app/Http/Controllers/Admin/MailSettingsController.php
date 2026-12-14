<?php

namespace Convoy\Http\Controllers\Admin;

use Convoy\Http\Controllers\ApiController;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Mail;
use Throwable;

class MailSettingsController extends ApiController
{
    public function index(): JsonResponse
    {
        $env = $this->readEnvMap();

        $encryption = $env['MAIL_ENCRYPTION'] ?? config('mail.mailers.smtp.encryption');
        if ($encryption === 'null' || $encryption === '' || $encryption === null) {
            $encryption = 'none';
        }

        $username = $env['MAIL_USERNAME'] ?? config('mail.mailers.smtp.username');
        if ($username === 'null') {
            $username = '';
        }

        $password = $env['MAIL_PASSWORD'] ?? config('mail.mailers.smtp.password');
        $hasPassword = $password !== null && $password !== '' && $password !== 'null';

        $fromName = $env['MAIL_FROM_NAME'] ?? config('mail.from.name', 'Convoy');
        if ($fromName === '${APP_NAME}') {
            $fromName = config('app.name', 'Convoy');
        }

        return new JsonResponse([
            'data' => [
                'mailer' => $env['MAIL_MAILER'] ?? config('mail.default', 'smtp'),
                'host' => $env['MAIL_HOST'] ?? config('mail.mailers.smtp.host', ''),
                'port' => (int) ($env['MAIL_PORT'] ?? config('mail.mailers.smtp.port', 587)),
                'username' => (string) ($username ?? ''),
                'has_password' => $hasPassword,
                'encryption' => strtolower((string) $encryption),
                'from_address' => (string) ($env['MAIL_FROM_ADDRESS'] ?? config('mail.from.address', '')),
                'from_name' => (string) $fromName,
            ],
        ]);
    }

    public function update(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'mailer' => ['required', 'in:smtp,sendmail,log'],
            'host' => ['required_if:mailer,smtp', 'nullable', 'string', 'max:255'],
            'port' => ['required_if:mailer,smtp', 'nullable', 'integer', 'min:1', 'max:65535'],
            'username' => ['nullable', 'string', 'max:255'],
            'password' => ['nullable', 'string', 'max:255'],
            'clear_password' => ['nullable', 'boolean'],
            'encryption' => ['required', 'in:tls,ssl,none'],
            'from_address' => ['required', 'email', 'max:255'],
            'from_name' => ['required', 'string', 'max:120'],
        ]);

        $updates = [
            'MAIL_MAILER' => $validated['mailer'],
            'MAIL_HOST' => (string) ($validated['host'] ?? ''),
            'MAIL_PORT' => (string) ($validated['port'] ?? 587),
            'MAIL_USERNAME' => trim((string) ($validated['username'] ?? '')) !== '' ? trim((string) $validated['username']) : 'null',
            'MAIL_ENCRYPTION' => $validated['encryption'] === 'none' ? 'null' : $validated['encryption'],
            'MAIL_FROM_ADDRESS' => $validated['from_address'],
            'MAIL_FROM_NAME' => $validated['from_name'],
        ];

        if (!empty($validated['clear_password'])) {
            $updates['MAIL_PASSWORD'] = 'null';
        } elseif (isset($validated['password']) && $validated['password'] !== '') {
            $updates['MAIL_PASSWORD'] = $validated['password'];
        }

        $this->writeEnvValues($updates);

        try {
            Artisan::call('config:clear');
        } catch (Throwable) {
        }

        // Queue workers load mail settings at boot: ask Horizon to restart
        // (supervisor brings it back) so queued emails use the new SMTP config.
        try {
            Artisan::call('horizon:terminate');
        } catch (Throwable) {
        }

        return $this->index();
    }

    public function test(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'to' => ['required', 'email', 'max:255'],
            'mailer' => ['nullable', 'in:smtp,sendmail,log'],
            'host' => ['nullable', 'string', 'max:255'],
            'port' => ['nullable', 'integer', 'min:1', 'max:65535'],
            'username' => ['nullable', 'string', 'max:255'],
            'password' => ['nullable', 'string', 'max:255'],
            'encryption' => ['nullable', 'in:tls,ssl,none'],
            'from_address' => ['nullable', 'email', 'max:255'],
            'from_name' => ['nullable', 'string', 'max:120'],
        ]);

        $env = $this->readEnvMap();
        $mailer = $validated['mailer'] ?? ($env['MAIL_MAILER'] ?? 'smtp');
        $host = $validated['host'] ?? ($env['MAIL_HOST'] ?? '');
        $port = (int) ($validated['port'] ?? ($env['MAIL_PORT'] ?? 587));
        $username = array_key_exists('username', $validated)
            ? $validated['username']
            : (($env['MAIL_USERNAME'] ?? null) === 'null' ? null : ($env['MAIL_USERNAME'] ?? null));
        $password = (isset($validated['password']) && $validated['password'] !== '')
            ? $validated['password']
            : (($env['MAIL_PASSWORD'] ?? null) === 'null' ? null : ($env['MAIL_PASSWORD'] ?? null));
        $enc = $validated['encryption'] ?? ($env['MAIL_ENCRYPTION'] ?? 'tls');
        $encryption = ($enc === 'none' || $enc === 'null' || $enc === '') ? null : $enc;
        $fromAddr = $validated['from_address'] ?? ($env['MAIL_FROM_ADDRESS'] ?? config('mail.from.address'));
        $fromName = $validated['from_name'] ?? ($env['MAIL_FROM_NAME'] ?? config('app.name', 'Convoy'));
        if ($fromName === '${APP_NAME}') {
            $fromName = config('app.name', 'Convoy');
        }

        config([
            'mail.default' => $mailer,
            'mail.mailers.smtp.host' => $host,
            'mail.mailers.smtp.port' => $port,
            'mail.mailers.smtp.username' => $username ?: null,
            'mail.mailers.smtp.password' => $password ?: null,
            'mail.mailers.smtp.encryption' => $encryption,
            'mail.from.address' => $fromAddr,
            'mail.from.name' => $fromName,
        ]);

        try {
            Mail::purge($mailer);
            Mail::mailer($mailer)->raw(
                "Hello!\n\nThis is a test email from " . $fromName . " (" . config('app.url') . ").\nYour SMTP configuration is working properly.\n\nSent at: " . now()->toDateTimeString(),
                function ($message) use ($validated, $fromAddr, $fromName) {
                    $message->from($fromAddr, $fromName)
                        ->to($validated['to'])
                        ->subject($fromName . ' — SMTP Test Email');
                }
            );

            return new JsonResponse([
                'data' => [
                    'sent' => true,
                    'to' => $validated['to'],
                ],
            ]);
        } catch (Throwable $e) {
            return new JsonResponse([
                'errors' => [[
                    'code' => 'SMTP_TEST_FAILED',
                    'status' => '422',
                    'detail' => $e->getMessage(),
                ]],
            ], 422);
        }
    }

    private function readEnvMap(): array
    {
        $path = base_path('.env');
        if (!is_readable($path)) {
            return [];
        }
        $map = [];
        foreach (file($path, FILE_IGNORE_NEW_LINES) ?: [] as $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || str_starts_with($trimmed, '#') || !str_contains($trimmed, '=')) {
                continue;
            }
            [$k, $v] = explode('=', $trimmed, 2);
            $k = trim($k);
            $v = trim($v);
            if (strlen($v) >= 2 && (($v[0] === '"' && str_ends_with($v, '"')) || ($v[0] === "'" && str_ends_with($v, "'")))) {
                $v = substr($v, 1, -1);
            }
            $map[$k] = $v;
        }

        return $map;
    }

    private function writeEnvValues(array $values): void
    {
        $path = base_path('.env');
        $content = file_get_contents($path);
        if ($content === false) {
            throw new \RuntimeException('Unable to read .env file.');
        }

        foreach ($values as $key => $raw) {
            $val = (string) $raw;
            $needsQuotes = $val !== 'null' && preg_match('/[\s#"\'\$]/', $val);
            $formatted = $needsQuotes ? '"' . str_replace('"', '\\"', $val) . '"' : $val;
            $pattern = '/^' . preg_quote($key, '/') . '=.*$/m';

            if (preg_match($pattern, $content)) {
                $content = preg_replace($pattern, "{$key}={$formatted}", $content, 1);
            } else {
                $content = rtrim($content) . "\n{$key}={$formatted}\n";
            }
        }

        file_put_contents($path, $content, LOCK_EX);
    }
}

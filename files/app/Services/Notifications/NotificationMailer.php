<?php

namespace Convoy\Services\Notifications;

use Convoy\Jobs\SendTemplateEmailJob;
use Convoy\Models\Address;
use Convoy\Models\EmailLog;
use Convoy\Models\NotificationTemplate;
use Convoy\Models\Server;
use Convoy\Models\User;
use Illuminate\Mail\Markdown;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\HtmlString;
use Throwable;

class NotificationMailer
{
    /** Variables never stored in plain text in the email log. */
    public const SENSITIVE = ['password', 'reset_url', 'setup_url'];

    /**
     * Queue a templated email to a user. Never throws: a notification
     * problem must not break the action that triggered it.
     */
    public function send(string $key, ?User $user, array $vars = []): ?EmailLog
    {
        try {
            if (!$user || !filter_var($user->email, FILTER_VALIDATE_EMAIL)) {
                return null;
            }

            $template = $this->template($key);
            if (!$template || !$template['enabled']) {
                return null;
            }

            $vars = $this->commonVars($user) + $vars;

            $subject = $this->renderText($template['subject'], $vars);
            $body = $this->renderMarkdown($template['body'], $vars);

            $masked = $vars;
            foreach (self::SENSITIVE as $k) {
                if (isset($masked[$k]) && $masked[$k] !== '') {
                    $masked[$k] = '••••••••';
                }
            }

            $log = EmailLog::create([
                'user_id' => $user->id,
                'to_email' => $user->email,
                'to_name' => $user->name,
                'template_key' => $key,
                'subject' => $this->renderText($template['subject'], $masked),
                'body' => $this->renderMarkdown($template['body'], $masked),
                'status' => 'queued',
            ]);

            SendTemplateEmailJob::dispatch($log->id, $subject, $body);

            return $log;
        } catch (Throwable $e) {
            Log::warning("Failed to queue '{$key}' email: " . $e->getMessage());

            return null;
        }
    }

    /** Send a server-related email to the server's owner. */
    public function sendForServer(string $key, Server $server, array $vars = []): ?EmailLog
    {
        try {
            $server->loadMissing('user');

            return $this->send($key, $server->user, $this->serverVars($server) + $vars);
        } catch (Throwable $e) {
            Log::warning("Failed to queue '{$key}' server email: " . $e->getMessage());

            return null;
        }
    }

    /** Email login details after a server is created or reinstalled. */
    public function sendServerCredentials(string $key, int $serverId, ?int $templateId, ?string $password): ?EmailLog
    {
        try {
            $server = Server::find($serverId);
            if (!$server) {
                return null;
            }

            $template = $templateId ? \Convoy\Models\Template::find($templateId) : null;
            $os = $template?->name ?? 'Unknown';
            $isWindows = str_contains(strtolower($os), 'windows');

            $username = $isWindows ? 'Administrator' : 'root';
            if (!$isWindows) {
                try {
                    $config = app(\Convoy\Repositories\Proxmox\Server\ProxmoxConfigRepository::class)
                        ->setServer($server)->getConfig();
                    $ciuser = collect($config)->where('key', '=', 'ciuser')->first()['value'] ?? null;
                    if (is_string($ciuser) && trim($ciuser) !== '') {
                        $username = trim(rawurldecode($ciuser));
                    }
                } catch (Throwable) {
                }
            }

            return $this->sendForServer($key, $server, [
                'os' => $os,
                'username' => $username,
                'password' => ($password !== null && $password !== '') ? $password : 'Unchanged (use your existing password)',
            ]);
        } catch (Throwable $e) {
            Log::warning("Failed to queue '{$key}' credentials email: " . $e->getMessage());

            return null;
        }
    }

    /** Current template (DB override or built-in default). */
    public function template(string $key): ?array
    {
        $default = TemplateRegistry::get($key);
        if (!$default) {
            return null;
        }

        $row = NotificationTemplate::where('key', $key)->first();

        return [
            'key' => $key,
            'subject' => $row?->subject ?? $default['subject'],
            'body' => $row?->body ?? $default['body'],
            'enabled' => $row?->enabled ?? true,
            'customized' => $row !== null,
        ];
    }

    public function commonVars(?User $user): array
    {
        return [
            'name' => $user?->name ?? '',
            'email' => $user?->email ?? '',
            'app_name' => (string) config('app.name'),
            'panel_url' => rtrim((string) config('app.url'), '/'),
            'time' => now()->format('d M Y, H:i T'),
        ];
    }

    public function serverVars(Server $server): array
    {
        $addresses = Address::where('server_id', $server->id)->get();
        $ipv4 = $addresses->firstWhere('type', 'ipv4')?->address;
        $ipv6 = $addresses->firstWhere('type', 'ipv6')?->address;

        return [
            'server_name' => (string) $server->name,
            'hostname' => (string) $server->hostname,
            'ip' => $ipv4 ?? $ipv6 ?? 'Not assigned',
            'ipv6' => $ipv6 ?? 'Not assigned',
            'server_url' => rtrim((string) config('app.url'), '/') . '/servers/' . $server->uuid_short,
            'cpu' => (string) $server->cpu,
            'memory' => self::bytes((int) $server->memory),
            'disk' => self::bytes((int) $server->disk),
        ];
    }

    public function renderText(string $text, array $vars): string
    {
        return trim(preg_replace_callback(
            '/\{\{\s*\$?([A-Za-z0-9_]+)\s*\}\}/',
            fn ($m) => (string) ($vars[$m[1]] ?? ''),
            $text,
        ));
    }

    /** Substitute variables into Markdown, escaping values so they render literally. */
    public function renderMarkdown(string $markdown, array $vars): string
    {
        $markdown = preg_replace_callback(
            '/\{\{\s*\$?([A-Za-z0-9_]+)\s*\}\}/',
            function ($m) use ($vars) {
                $value = (string) ($vars[$m[1]] ?? '');
                // URLs are left intact so they work inside [text](url) links.
                if (preg_match('#^https?://\S+$#i', $value)) {
                    return $value;
                }

                return self::escapeMarkdown($value);
            },
            str_replace(["\r\n", "\r"], "\n", $markdown),
        );

        // Remove indentation (it would turn lines into code blocks) and keep
        // every line break as a real line break, like the original layout.
        $lines = array_map(function ($line) {
            $line = rtrim(ltrim($line));

            return $line === '' ? '' : $line . '  ';
        }, explode("\n", $markdown));

        return trim(implode("\n", $lines));
    }

    /** Render the full HTML email (same layout as all Laravel mail). */
    public function renderHtml(string $markdownBody): string
    {
        return (string) app(Markdown::class)->render('emails.template', [
            'body' => new HtmlString($markdownBody),
        ]);
    }

    public static function escapeMarkdown(string $value): string
    {
        $value = htmlspecialchars($value, ENT_NOQUOTES | ENT_SUBSTITUTE, 'UTF-8');

        return preg_replace('/([\\\\`*_\[\]{}()#+\-.!|~])/', '\\\\$1', $value);
    }

    public static function bytes(int $bytes): string
    {
        if ($bytes <= 0) {
            return '0 B';
        }
        $units = ['B', 'KB', 'MB', 'GB', 'TB'];
        $i = (int) floor(log($bytes, 1024));
        $i = min($i, count($units) - 1);
        $value = $bytes / (1024 ** $i);

        return rtrim(rtrim(number_format($value, 2, '.', ''), '0'), '.') . ' ' . $units[$i];
    }

    /** Best-effort client IP (behind Cloudflare / reverse proxy). */
    public static function clientIp(): string
    {
        $request = request();
        if (!$request) {
            return 'Unknown';
        }
        $cf = $request->header('CF-Connecting-IP');
        if ($cf && filter_var($cf, FILTER_VALIDATE_IP)) {
            return $cf;
        }
        $xff = $request->header('X-Forwarded-For');
        if ($xff) {
            $first = trim(explode(',', $xff)[0]);
            if (filter_var($first, FILTER_VALIDATE_IP)) {
                return $first;
            }
        }

        return (string) $request->ip();
    }

    /** "Chrome on Windows" style description of a user agent. */
    public static function device(?string $ua): string
    {
        $ua = (string) $ua;
        if ($ua === '') {
            return 'Unknown device';
        }

        $browser = match (true) {
            str_contains($ua, 'Edg/') => 'Edge',
            str_contains($ua, 'OPR/') || str_contains($ua, 'Opera') => 'Opera',
            str_contains($ua, 'SamsungBrowser') => 'Samsung Internet',
            str_contains($ua, 'Firefox/') => 'Firefox',
            str_contains($ua, 'Chrome/') || str_contains($ua, 'CriOS') => 'Chrome',
            str_contains($ua, 'Safari/') => 'Safari',
            (bool) preg_match('/curl|wget|python|okhttp|Go-http/i', $ua) => 'API client',
            default => 'Unknown browser',
        };

        $os = match (true) {
            str_contains($ua, 'Windows') => 'Windows',
            str_contains($ua, 'Android') => 'Android',
            str_contains($ua, 'iPhone') || str_contains($ua, 'iPad') => 'iOS',
            str_contains($ua, 'Mac OS X') || str_contains($ua, 'Macintosh') => 'macOS',
            str_contains($ua, 'CrOS') => 'ChromeOS',
            str_contains($ua, 'Linux') => 'Linux',
            default => null,
        };

        return $os ? "{$browser} on {$os}" : $browser;
    }
}

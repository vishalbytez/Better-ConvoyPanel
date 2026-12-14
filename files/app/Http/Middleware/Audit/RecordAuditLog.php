<?php

namespace Convoy\Http\Middleware\Audit;

use Closure;
use Convoy\Models\User;
use Convoy\Services\Audit\AuditLogger;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Records state-changing requests made by everyone: administrators (admin
 * panel, impersonation), customers (client area) and API tokens.
 */
class RecordAuditLog
{
    private const SKIP_METHODS = ['GET', 'HEAD', 'OPTIONS'];

    /** Client-area routes that are too noisy / trivial to audit. */
    private const CLIENT_SKIP_PATTERNS = [
        '#/files/upload/(init|chunk|abort)#', '#/terminal#', '#/display#', '#/vnc#',
        '#/disk-usage#', '#/generate-ssh-key#', '#/apps/status#',
    ];

    public function handle(Request $request, Closure $next, string $area = 'admin'): Response
    {
        $response = $next($request);

        if (in_array($request->method(), self::SKIP_METHODS, true)) {
            return $response;
        }

        $user = $request->user();
        $impersonatorId = $request->hasSession() ? $request->session()->get('impersonator_id') : null;

        $actor = $impersonatorId ? (User::find($impersonatorId) ?? $user) : $user;
        $actorType = 'admin';
        $note = null;

        if ($area === 'client') {
            foreach (self::CLIENT_SKIP_PATTERNS as $pattern) {
                if (preg_match($pattern, $request->path())) {
                    return $response;
                }
            }

            if ($impersonatorId) {
                $note = $user ? "while impersonating {$user->email}" : 'while impersonating';
            } elseif (!$user?->root_admin) {
                $actorType = 'user';
            }
        } elseif ($area === 'application') {
            $actorType = 'api';
        }

        $action = $this->action($request);
        if (in_array($action, ['notification_template.preview'], true)) {
            return $response;
        }
        [$subjectType, $subjectLabel] = $this->subject($request);
        $description = $this->describe($request, $action, $subjectLabel);
        if ($note) {
            $description .= " ({$note})";
        }

        AuditLogger::log($action, $description, $actor instanceof User ? $actor : null, [
            'actor_type' => $actorType,
            'actor_name' => $actorType === 'api' ? (($actor?->name ?? 'API') . ' (API token)') : null,
            'subject_type' => $subjectType,
            'subject_label' => $subjectLabel,
            'server_id' => ($request->route()?->parameter('server') instanceof \Convoy\Models\Server)
                ? $request->route()->parameter('server')->id
                : null,
            'status_code' => $response->getStatusCode(),
            'properties' => [
                'area' => $area,
                'input' => AuditLogger::sanitize($request->except(['_token'])),
            ],
        ]);

        return $response;
    }

    private function action(Request $request): string
    {
        $uses = (string) ($request->route()?->getActionName() ?? '');
        if (str_contains($uses, '@')) {
            [$class, $method] = explode('@', $uses);
            $controller = Str::of(class_basename($class))->replaceLast('Controller', '')->snake()->toString();

            return "{$controller}.{$method}";
        }

        return strtolower($request->method()) . ':' . $request->path();
    }

    /** @return array{0: ?string, 1: ?string} */
    private function subject(Request $request): array
    {
        $params = $request->route()?->parameters() ?? [];
        // The most specific model is usually the last parameter; prefer servers/users though.
        // Prefer the server, then the user, otherwise the most specific model.
        $chosen = null;
        foreach ($params as $value) {
            if ($value instanceof Model) {
                $chosen = $value;
            }
        }
        foreach (['user', 'server'] as $preferred) {
            if (($params[$preferred] ?? null) instanceof Model) {
                $chosen = $params[$preferred];
            }
        }

        if (!$chosen) {
            return [null, null];
        }

        $label = $chosen->getAttribute('name')
            ?? $chosen->getAttribute('email')
            ?? $chosen->getAttribute('short_code')
            ?? $chosen->getAttribute('address')
            ?? $chosen->getKey();

        if ($chosen instanceof User) {
            $label = $chosen->email;
        }

        return [class_basename($chosen), (string) $label];
    }

    private function describe(Request $request, string $action, ?string $subject): string
    {
        $s = $subject ? " \"{$subject}\"" : '';
        $input = $request->all();

        $map = [
            'server.store' => 'Created server "' . ($input['name'] ?? '') . '"',
            'server.update' => "Updated server{$s}",
            'server.destroy' => "Deleted server{$s}",
            'server.suspend' => "Suspended server{$s}",
            'server.unsuspend' => "Unsuspended server{$s}",
            'server.power' => 'Sent power action "' . ($input['state'] ?? $input['action'] ?? '') . "\" to server{$s}",
            'server.bulk' => 'Bulk action "' . ($input['action'] ?? '') . '" on ' . count((array) ($input['ids'] ?? $input['servers'] ?? [])) . ' servers',
            'server.retry_provision' => "Retried provisioning of server{$s}",
            'server.update_build' => "Updated build settings of server{$s}",
            'build.update' => "Updated build settings of server{$s}",
            'user.store' => 'Created user "' . ($input['email'] ?? '') . '"',
            'user.update' => "Updated user{$s}" . (!empty($input['password']) ? ' (password changed)' : ''),
            'user.destroy' => "Deleted user{$s}",
            'impersonation.start' => "Started impersonating user{$s}",
            'impersonation.stop' => 'Stopped impersonating and returned to admin account',
            'node.store' => 'Created node "' . ($input['name'] ?? '') . '"',
            'node.update' => "Updated node{$s}",
            'node.destroy' => "Deleted node{$s}",
            'location.store' => 'Created location "' . ($input['short_code'] ?? '') . '"',
            'location.update' => "Updated location{$s}",
            'location.destroy' => "Deleted location{$s}",
            'address_pool.store' => 'Created IP pool "' . ($input['name'] ?? '') . '"',
            'address_pool.update' => "Updated IP pool{$s}",
            'address_pool.destroy' => "Deleted IP pool{$s}",
            'address.store' => "Added IP address(es) to pool",
            'address.update' => "Updated IP address{$s}",
            'address.destroy' => "Deleted IP address{$s}",
            'coterm.store' => 'Created Coterm "' . ($input['name'] ?? '') . '"',
            'coterm.update' => "Updated Coterm{$s}",
            'coterm.destroy' => "Deleted Coterm{$s}",
            'coterm.update_attached_nodes' => "Updated nodes of Coterm{$s}",
            'coterm.reset_coterm_token' => "Reset token of Coterm{$s}",
            'token.store' => 'Created API token "' . ($input['name'] ?? '') . '"',
            'token.destroy' => 'Deleted API token',
            'mail_settings.update' => 'Updated mail / SMTP settings',
            'mail_settings.test' => 'Sent SMTP test email to ' . ($input['to'] ?? ''),
            'notification_template.update' => "Updated email template \"{$request->route('key')}\"",
            'notification_template.reset' => "Reset email template \"{$request->route('key')}\" to default",
            'notification_template.test' => "Sent test email for template \"{$request->route('key')}\" to " . ($input['to'] ?? ''),
            'task.flush' => 'Cleared all failed jobs',
            'task.retry' => 'Retried failed job',
            'task.forget' => 'Deleted failed job',
            'task.retry_latest' => 'Retried latest failed jobs',
            'task.clear_server_status' => "Cleared stuck status of server{$s}",
            'settings.reinstall' => "Reinstalled server{$s}",
            'settings.update_auth_settings' => ($input['type'] ?? '') === 'password'
                ? 'Changed password of user "' . ($input['username'] ?? 'root') . "\" on server{$s}"
                : "Updated SSH keys of server{$s}",
            'ssh_keys.destroy' => 'Removed SSH key for "' . ($input['username'] ?? 'root') . "\" on server{$s}",
            'network_firewall.install_ssh_key' => 'Installed SSH key for "' . ($input['username'] ?? 'root') . "\" on server{$s}",
            'backup.store' => "Created backup on server{$s}",
            'backup.restore' => "Restored backup on server{$s}",
            'backup.destroy' => "Deleted backup on server{$s}",
            'power.send' => "Sent power action on server{$s}",
            'server.update_state' => 'Power action "' . ($input['state'] ?? '') . "\" on server{$s}",
            'settings.rename' => 'Renamed server' . $s . (isset($input['name']) ? ' to "' . $input['name'] . '"' : ''),
            'settings.update_network_settings' => "Changed network settings of server{$s}",
            'settings.update_boot_order' => "Changed boot order of server{$s}",
            'settings.mount_media' => "Mounted ISO on server{$s}",
            'settings.unmount_media' => "Unmounted ISO from server{$s}",
            'network_firewall.update_internet' => (!empty($input['enabled']) ? 'Enabled' : 'Disabled') . " internet access of server{$s}",
            'network_firewall.update_firewall' => "Changed firewall settings of server{$s}",
            'network_firewall.add_firewall_rule' => "Added firewall rule on server{$s}",
            'network_firewall.delete_firewall_rule' => "Deleted firewall rule on server{$s}",
            'app_installer.install' => 'Installed app "' . ($input['app_id'] ?? $input['app'] ?? '') . "\" on server{$s}",
            'app_installer.package_action' => 'Package action "' . ($input['action'] ?? '') . "\" on server{$s}",
            'server.create_console_session' => "Opened the console of server{$s}",
            'file_manager.write' => 'Edited file "' . ($input['path'] ?? '') . "\" on server{$s}",
            'file_manager.create' => 'Created ' . (($input['type'] ?? '') === 'directory' ? 'folder' : 'file') . ' "' . ($input['path'] ?? $input['name'] ?? '') . "\" on server{$s}",
            'file_manager.rename' => 'Renamed "' . ($input['from'] ?? $input['path'] ?? '') . '" to "' . ($input['to'] ?? $input['name'] ?? '') . "\" on server{$s}",
            'file_manager.delete' => 'Deleted ' . (is_array($input['paths'] ?? null) ? count($input['paths']) . ' item(s)' : '"' . ($input['path'] ?? '') . '"') . " on server{$s}",
            'file_manager.upload' => 'Uploaded "' . ($request->file('file')?->getClientOriginalName() ?? 'a file') . '" to "' . ($input['directory'] ?? '') . "\" on server{$s}",
            'file_manager.upload_complete' => 'Uploaded file "' . ($input['target_path'] ?? '') . "\" to server{$s}",
            'schedule.store' => 'Created schedule "' . ($input['name'] ?? '') . "\" on server{$s}",
            'schedule.update' => 'Updated schedule "' . ($input['name'] ?? '') . "\" on server{$s}",
            'schedule.destroy' => "Deleted a schedule on server{$s}",
            'schedule.run' => "Ran a schedule manually on server{$s}",
            'schedule.store_task' => 'Added task "' . ($input['action'] ?? '') . "\" to a schedule on server{$s}",
            'schedule.update_task' => "Updated a schedule task on server{$s}",
            'schedule.destroy_task' => "Deleted a schedule task on server{$s}",
            'subuser.store' => 'Gave "' . ($input['email'] ?? '') . "\" access to server{$s}",
            'subuser.update' => "Changed a user's permissions on server{$s}",
            'subuser.destroy' => "Removed a user's access to server{$s}",
            'subuser.resend' => "Resent an invitation for server{$s}",
            'ssh_keys.destroy_key' => 'Removed SSH key for "' . ($input['username'] ?? 'root') . "\" on server{$s}",
        ];

        if (isset($map[$action])) {
            return $map[$action];
        }

        // Actions are stored as controller.methodName; the map uses snake_case methods.
        [$c, $m] = array_pad(explode('.', $action, 2), 2, '');
        $snake = $c . '.' . Str::snake($m);
        if (isset($map[$snake])) {
            return $map[$snake];
        }

        // Generic fallback: "Store node template" etc.
        [$controller, $method] = array_pad(explode('.', $action, 2), 2, '');
        $verb = match ($method) {
            'store' => 'Created',
            'update' => 'Updated',
            'destroy' => 'Deleted',
            default => Str::headline($method),
        };

        return trim("{$verb} " . Str::headline($controller)) . $s;
    }
}

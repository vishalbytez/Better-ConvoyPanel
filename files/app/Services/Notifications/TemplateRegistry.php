<?php

namespace Convoy\Services\Notifications;

/**
 * Built-in email notification templates. Every template uses the same
 * Markdown layout; admins can edit subject/body from the panel and reset
 * back to these defaults at any time.
 *
 * Placeholders use {{ variable }} (a leading $ is also accepted).
 */
class TemplateRegistry
{
    /** Variables available in every template. */
    public const COMMON_VARIABLES = [
        'name' => 'Recipient name',
        'email' => 'Recipient email address',
        'app_name' => 'Panel / company name',
        'panel_url' => 'Control panel URL',
        'time' => 'Date & time of the event',
    ];

    private const SERVER_VARIABLES = [
        'server_name' => 'Server name',
        'hostname' => 'Server hostname',
        'ip' => 'Primary IPv4 address',
        'ipv6' => 'Primary IPv6 address',
        'server_url' => 'Link to the server in the panel',
    ];

    public static function all(): array
    {
        $s = self::SERVER_VARIABLES;

        return [
            'login' => [
                'name' => 'New Login',
                'description' => 'Sent when someone logs in to the control panel.',
                'variables' => ['ip' => 'IP address of the login', 'device' => 'Browser and operating system'],
                'subject' => 'New login to your {{ app_name }} account',
                'body' => <<<'MD'
# New login detected

A new login was detected on your account.

- IP: {{ ip }}
- Device: {{ device }}
- Time: {{ time }}

**If this was you**
You can ignore this message, there is no need to take any action.

**If this wasn't you**
Please change your password immediately and contact support. You can access your account [here]({{ panel_url }}).
MD,
            ],

            'password_reset' => [
                'name' => 'Password Reset',
                'description' => 'Sent when someone requests a password reset link from the login screen.',
                'variables' => [
                    'reset_url' => 'One-time password reset link',
                    'expires' => 'How long the link is valid',
                    'ip' => 'IP address that requested the reset',
                    'device' => 'Browser and operating system',
                ],
                'subject' => 'Reset your {{ app_name }} password',
                'body' => <<<'MD'
# Reset your password

We received a request to reset the password for your account.

- IP: {{ ip }}
- Device: {{ device }}
- Time: {{ time }}

**Reset your password**
Click [here]({{ reset_url }}) to choose a new password. This link can only be used once and expires in {{ expires }}.

**If this wasn't you**
You can safely ignore this email, your password will not be changed. Never share this link with anyone.
MD,
            ],

            'account_created' => [
                'name' => 'Account Created',
                'description' => 'Sent when an administrator creates a new account.',
                'variables' => ['password' => 'Account password'],
                'subject' => 'Welcome to {{ app_name }}',
                'body' => <<<'MD'
# Welcome to {{ app_name }}

Your control panel account has been created.

- Panel: {{ panel_url }}
- Email: {{ email }}
- Password: {{ password }}
- Time: {{ time }}

**Next steps**
Log in to the control panel [here]({{ panel_url }}) to manage your servers.

**Keep it safe**
We recommend changing your password after your first login and never sharing it with anyone.
MD,
            ],

            'account_password_changed' => [
                'name' => 'Account Password Changed',
                'description' => 'Sent when the control panel account password is changed.',
                'variables' => ['ip' => 'IP address that made the change'],
                'subject' => 'Your {{ app_name }} password was changed',
                'body' => <<<'MD'
# Password changed

The password for your control panel account was changed.

- Email: {{ email }}
- IP: {{ ip }}
- Time: {{ time }}

**If this was you**
You can ignore this message, there is no need to take any action.

**If this wasn't you**
Please contact support immediately so we can secure your account.
MD,
            ],

            'server_created' => [
                'name' => 'Server Created',
                'description' => 'Sent when a new server has finished installing. Includes login credentials.',
                'variables' => $s + [
                    'os' => 'Operating system / template',
                    'username' => 'Login username',
                    'password' => 'Login password',
                    'cpu' => 'CPU cores',
                    'memory' => 'Memory',
                    'disk' => 'Disk size',
                ],
                'subject' => 'Your server {{ server_name }} is ready',
                'body' => <<<'MD'
# Your server is ready

Your new server has been installed and is ready to use.

- Server: {{ server_name }}
- IP Address: {{ ip }}
- Operating System: {{ os }}
- Username: {{ username }}
- Password: {{ password }}

**Resources**
- CPU: {{ cpu }} Cores
- Memory: {{ memory }}
- Disk: {{ disk }}

**Getting started**
Connect with SSH (Linux) or Remote Desktop (Windows) using the details above, or manage it from the panel [here]({{ server_url }}).

**Keep it safe**
We recommend changing the password after your first login.
MD,
            ],

            'server_reinstalled' => [
                'name' => 'Server Reinstalled',
                'description' => 'Sent when a server reinstall has finished. Includes the new login credentials.',
                'variables' => $s + [
                    'os' => 'Operating system / template',
                    'username' => 'Login username',
                    'password' => 'Login password',
                ],
                'subject' => 'Server {{ server_name }} has been reinstalled',
                'body' => <<<'MD'
# Server reinstalled

Your server has been reinstalled and is ready to use. All previous data on the disk has been erased.

- Server: {{ server_name }}
- IP Address: {{ ip }}
- Operating System: {{ os }}
- Username: {{ username }}
- Password: {{ password }}
- Time: {{ time }}

**Getting started**
Connect with SSH (Linux) or Remote Desktop (Windows) using the details above, or manage it from the panel [here]({{ server_url }}).

**If this wasn't you**
Please change your account password and contact support immediately.
MD,
            ],

            'server_password_changed' => [
                'name' => 'Server Password Changed',
                'description' => 'Sent when the login password of a server is changed from the panel.',
                'variables' => $s + [
                    'username' => 'User whose password changed',
                    'password' => 'New password (not included by default)',
                    'changed_ip' => 'IP address that made the change',
                ],
                'subject' => 'Password changed on {{ server_name }}',
                'body' => <<<'MD'
# Server password changed

The login password on your server was changed.

- Server: {{ server_name }}
- IP Address: {{ ip }}
- Username: {{ username }}
- Changed from IP: {{ changed_ip }}
- Time: {{ time }}

**If this was you**
You can ignore this message, there is no need to take any action.

**If this wasn't you**
Please change your account password and reset the server password [here]({{ server_url }}).
MD,
            ],

            'ssh_key_added' => [
                'name' => 'SSH Key Added',
                'description' => 'Sent when an SSH key is installed on a server.',
                'variables' => $s + [
                    'username' => 'Server user the key was added for',
                    'key_name' => 'Key comment / name',
                    'fingerprint' => 'Key fingerprint',
                ],
                'subject' => 'New SSH key added to {{ server_name }}',
                'body' => <<<'MD'
# New SSH key added

A new SSH key was added to your server.

- Server: {{ server_name }}
- IP Address: {{ ip }}
- User: {{ username }}
- Key: {{ key_name }}
- Fingerprint: {{ fingerprint }}
- Time: {{ time }}

**If this was you**
You can ignore this message, there is no need to take any action.

**If this wasn't you**
Remove the key immediately [here]({{ server_url }}) and contact support.
MD,
            ],

            'ssh_key_removed' => [
                'name' => 'SSH Key Removed',
                'description' => 'Sent when an SSH key is removed from a server.',
                'variables' => $s + [
                    'username' => 'Server user the key was removed from',
                    'key_name' => 'Key comment / name',
                    'fingerprint' => 'Key fingerprint',
                ],
                'subject' => 'SSH key removed from {{ server_name }}',
                'body' => <<<'MD'
# SSH key removed

An SSH key was removed from your server.

- Server: {{ server_name }}
- IP Address: {{ ip }}
- User: {{ username }}
- Key: {{ key_name }}
- Fingerprint: {{ fingerprint }}
- Time: {{ time }}

**If this was you**
You can ignore this message, there is no need to take any action.

**If this wasn't you**
Please contact support immediately.
MD,
            ],

            'backup_restore_started' => [
                'name' => 'Backup Restore Started',
                'description' => 'Sent when a backup restore is started on a server.',
                'variables' => $s + ['backup_name' => 'Backup name'],
                'subject' => 'Restoring backup on {{ server_name }}',
                'body' => <<<'MD'
# Backup restore started

A backup is being restored on your server. The current disk contents will be replaced.

- Server: {{ server_name }}
- IP Address: {{ ip }}
- Backup: {{ backup_name }}
- Time: {{ time }}

**What happens next**
Your server will be unavailable until the restore completes. You can follow the progress [here]({{ server_url }}).
MD,
            ],

            'server_suspended' => [
                'name' => 'Server Suspended',
                'description' => 'Sent when a server is suspended.',
                'variables' => $s,
                'subject' => 'Server {{ server_name }} has been suspended',
                'body' => <<<'MD'
# Server suspended

Your server has been suspended and is currently offline.

- Server: {{ server_name }}
- IP Address: {{ ip }}
- Time: {{ time }}

**What to do**
This usually happens because of an unpaid invoice or a policy issue. Please contact support or check your billing account to restore access.
MD,
            ],

            'server_unsuspended' => [
                'name' => 'Server Unsuspended',
                'description' => 'Sent when a suspended server is reactivated.',
                'variables' => $s,
                'subject' => 'Server {{ server_name }} has been reactivated',
                'body' => <<<'MD'
# Server reactivated

Your server has been unsuspended and is starting back up.

- Server: {{ server_name }}
- IP Address: {{ ip }}
- Time: {{ time }}

You can manage your server from the panel [here]({{ server_url }}).
MD,
            ],

            'server_deleted' => [
                'name' => 'Server Deleted',
                'description' => 'Sent when a server is deleted.',
                'variables' => $s,
                'subject' => 'Server {{ server_name }} has been deleted',
                'body' => <<<'MD'
# Server deleted

Your server has been deleted. All data on it, including backups, has been permanently removed.

- Server: {{ server_name }}
- IP Address: {{ ip }}
- Time: {{ time }}

**If you did not expect this**
Please contact support as soon as possible.
MD,
            ],

            'server_shared' => [
                'name' => 'Server Shared With You',
                'description' => 'Sent to an existing user when a server owner gives them access to a server.',
                'variables' => $s + [
                    'owner_name' => 'Name of the server owner',
                    'owner_email' => 'Email of the server owner',
                    'permissions_list' => 'What the user is allowed to do',
                ],
                'subject' => '{{ owner_name }} shared a server with you',
                'body' => <<<'MD'
# A server was shared with you

{{ owner_name }} ({{ owner_email }}) gave you access to a server.

- Server: {{ server_name }}
- IP Address: {{ ip }}
- Access: {{ permissions_list }}
- Time: {{ time }}

**What to do**
Log in with your existing account and open the server [here]({{ server_url }}).

**If you don't know this person**
You can ignore this email or contact support.
MD,
            ],

            'subuser_invite' => [
                'name' => 'Subuser Invitation (new account)',
                'description' => 'Sent when a server owner adds someone who has no account yet. Contains a link to the account setup page (valid 24 hours, single use).',
                'variables' => $s + [
                    'owner_name' => 'Name of the person who sent the invite',
                    'owner_email' => 'Email of the person who sent the invite',
                    'permissions_list' => 'What the user is allowed to do',
                    'setup_url' => 'Secure link to the account setup page',
                    'expires' => 'How long the link is valid',
                ],
                'subject' => '{{ owner_name }} invited you to {{ app_name }}',
                'body' => <<<'MD'
# You've been invited

Hey, you have been invited by **{{ owner_name }}** ({{ owner_email }}) to help manage a server on {{ app_name }}.

- Server: {{ server_name }}
- IP Address: {{ ip }}
- Access: {{ permissions_list }}
- Time: {{ time }}

**Set up your account**
Please tap [here]({{ setup_url }}) to set up your account and choose your password. This link is valid for {{ expires }} and can only be used once.

**If you don't know this person**
Please ignore this email. Your account will not be usable until the setup is completed.
MD,
            ],

            'schedule_failed' => [
                'name' => 'Schedule Failed',
                'description' => 'Sent to the server owner when an automatic schedule (backup, reboot, etc.) fails.',
                'variables' => $s + [
                    'schedule_name' => 'Schedule name',
                    'schedule_action' => 'What the schedule does',
                    'error' => 'Why it failed',
                ],
                'subject' => 'Schedule "{{ schedule_name }}" failed on {{ server_name }}',
                'body' => <<<'MD'
# Scheduled task failed

A scheduled task on your server could not be completed.

- Server: {{ server_name }}
- IP Address: {{ ip }}
- Schedule: {{ schedule_name }}
- Task: {{ schedule_action }}
- Reason: {{ error }}
- Time: {{ time }}

**What to do**
Check the schedule [here]({{ server_url }}). It will try again at its next run.
MD,
            ],
        ];
    }

    public static function get(string $key): ?array
    {
        return self::all()[$key] ?? null;
    }

    public static function variablesFor(string $key): array
    {
        return self::COMMON_VARIABLES + (self::get($key)['variables'] ?? []);
    }

    /** Example values used for previews and test emails. */
    public static function sampleData(): array
    {
        return [
            'name' => 'John Doe',
            'email' => 'john@example.com',
            'app_name' => config('app.name'),
            'panel_url' => rtrim((string) config('app.url'), '/'),
            'time' => now()->format('d M Y, H:i T'),
            'ip' => '203.0.113.10',
            'device' => 'Chrome on Windows',
            'server_name' => 'my-vps',
            'hostname' => 'my-vps.example.com',
            'ipv6' => '2001:db8::10',
            'server_url' => rtrim((string) config('app.url'), '/') . '/servers/a1b2c3d4',
            'os' => 'Ubuntu 24.04',
            'username' => 'root',
            'password' => 'Xk9#pL2mQ7vR',
            'cpu' => '2',
            'memory' => '4 GB',
            'disk' => '50 GB',
            'changed_ip' => '203.0.113.10',
            'key_name' => 'laptop@home',
            'fingerprint' => 'SHA256:FuSEhdtVaz1UNuGKdh3jG6D//7HUymMQ/duvKhOnivo',
            'backup_name' => 'Daily backup',
            'owner_name' => 'Jane Smith',
            'owner_email' => 'jane@example.com',
            'permissions_list' => 'Power, Console, File Manager',
            'schedule_name' => 'Nightly backup',
            'schedule_action' => 'Create backup',
            'error' => 'Backup limit reached (3). Enable "keep last" to rotate old backups.',
            'reset_url' => rtrim((string) config('app.url'), '/') . '/auth/password/reset/example-token?email=john%40example.com',
            'setup_url' => rtrim((string) config('app.url'), '/') . '/auth/invite/example-token?email=john%40example.com',
            'expires' => config('auth.passwords.users.expire', 60) . ' minutes',
        ];
    }
}

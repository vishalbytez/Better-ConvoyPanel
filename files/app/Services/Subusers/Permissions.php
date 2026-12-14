<?php

namespace Convoy\Services\Subusers;

use Convoy\Models\Server;
use Convoy\Models\ServerSubuser;
use Convoy\Models\User;
use Illuminate\Http\Request;

/**
 * Permissions that a server owner can grant to subusers, and the mapping from
 * client API routes to the permission each one requires.
 *
 * Owner-only (never grantable): managing subusers.
 */
class Permissions
{
    public const OWNER_ONLY = 'owner';

    public const GROUPS = [
        'power' => [
            'label' => 'Power',
            'description' => 'Control the power state of the server.',
            'permissions' => [
                'power.start' => 'Start the server',
                'power.restart' => 'Restart the server',
                'power.stop' => 'Shut down / force stop (kill) the server',
            ],
        ],
        'console' => [
            'label' => 'Console',
            'description' => 'Open the live display (VNC/noVNC) and terminal.',
            'permissions' => [
                'console' => 'Access the display and terminal',
            ],
        ],
        'files' => [
            'label' => 'File Manager',
            'description' => 'Browse and manage files inside the server.',
            'permissions' => [
                'files.read' => 'View and download files',
                'files.write' => 'Create, edit, rename and upload files',
                'files.delete' => 'Delete files',
            ],
        ],
        'apps' => [
            'label' => 'Apps',
            'description' => 'One-click apps and system packages.',
            'permissions' => [
                'apps.view' => 'View apps and packages',
                'apps.install' => 'Install / remove apps and packages',
            ],
        ],
        'backups' => [
            'label' => 'Backups',
            'description' => 'Server backups.',
            'permissions' => [
                'backups.view' => 'View backups',
                'backups.create' => 'Create backups',
                'backups.restore' => 'Restore backups (overwrites the server)',
                'backups.delete' => 'Delete backups',
            ],
        ],
        'schedules' => [
            'label' => 'Schedules',
            'description' => 'Automatic backups, reboots and other tasks.',
            'permissions' => [
                'schedules.view' => 'View schedules',
                'schedules.manage' => 'Create, edit, run and delete schedules',
            ],
        ],
        'network' => [
            'label' => 'Network',
            'description' => 'Network settings, internet access and firewall.',
            'permissions' => [
                'network.view' => 'View network settings and firewall',
                'network.manage' => 'Change network settings and firewall rules',
            ],
        ],
        'hardware' => [
            'label' => 'Hardware',
            'description' => 'Boot order and ISO media.',
            'permissions' => [
                'hardware.view' => 'View boot order and ISOs',
                'hardware.manage' => 'Change boot order, mount / unmount ISOs',
            ],
        ],
        'security' => [
            'label' => 'Security',
            'description' => 'Server login credentials.',
            'permissions' => [
                'security.password' => 'Change the server login password',
                'security.ssh_keys' => 'View, add and remove SSH keys',
            ],
        ],
        'settings' => [
            'label' => 'Settings',
            'description' => 'Dangerous server-wide actions.',
            'permissions' => [
                'settings.rename' => 'Rename the server',
                'settings.reinstall' => 'Reinstall the operating system (wipes all data)',
            ],
        ],
        'activity' => [
            'label' => 'Activity',
            'description' => 'Audit trail of everything done on the server.',
            'permissions' => [
                'activity.view' => 'View the activity log',
            ],
        ],
    ];

    /** Controller@method => permission (string) | any-of permissions (array) | null (always allowed). */
    private const ROUTES = [
        'ServerController@index' => null,
        'ServerController@details' => null,
        'ServerController@getState' => null,
        'ServerController@diskUsage' => null,
        'FileManagerController@osInfo' => null,
        'ServerController@createConsoleSession' => 'console',

        'AppInstallerController@index' => 'apps.view',
        'AppInstallerController@status' => 'apps.view',
        'AppInstallerController@jobStatus' => 'apps.view',
        'AppInstallerController@searchPackages' => 'apps.view',
        'AppInstallerController@install' => 'apps.install',
        'AppInstallerController@packageAction' => 'apps.install',

        'FileManagerController@list' => 'files.read',
        'FileManagerController@read' => 'files.read',
        'FileManagerController@download' => 'files.read',
        'FileManagerController@write' => 'files.write',
        'FileManagerController@create' => 'files.write',
        'FileManagerController@rename' => 'files.write',
        'FileManagerController@upload' => 'files.write',
        'FileManagerController@uploadInit' => 'files.write',
        'FileManagerController@uploadChunk' => 'files.write',
        'FileManagerController@uploadComplete' => 'files.write',
        'FileManagerController@uploadAbort' => 'files.write',
        'FileManagerController@delete' => 'files.delete',

        'BackupController@index' => 'backups.view',
        'BackupController@store' => 'backups.create',
        'BackupController@restore' => 'backups.restore',
        'BackupController@destroy' => 'backups.delete',

        'ScheduleController@index' => 'schedules.view',
        'ScheduleController@store' => 'schedules.manage',
        'ScheduleController@update' => 'schedules.manage',
        'ScheduleController@destroy' => 'schedules.manage',
        'ScheduleController@run' => 'schedules.manage',
        'ScheduleController@storeTask' => 'schedules.manage',
        'ScheduleController@updateTask' => 'schedules.manage',
        'ScheduleController@destroyTask' => 'schedules.manage',

        'SettingsController@rename' => 'settings.rename',
        'SettingsController@getTemplateGroups' => 'settings.reinstall',
        'SettingsController@reinstall' => 'settings.reinstall',
        'SettingsController@getBootOrder' => 'hardware.view',
        'SettingsController@getMedia' => 'hardware.view',
        'SettingsController@updateBootOrder' => 'hardware.manage',
        'SettingsController@mountMedia' => 'hardware.manage',
        'SettingsController@unmountMedia' => 'hardware.manage',
        'SettingsController@getNetworkSettings' => 'network.view',
        'SettingsController@updateNetworkSettings' => 'network.manage',
        'SettingsController@getAuthSettings' => ['security.password', 'security.ssh_keys'],
        'SettingsController@updateAuthSettings' => ['security.password', 'security.ssh_keys'],

        'NetworkFirewallController@getFirewall' => 'network.view',
        'NetworkFirewallController@updateInternet' => 'network.manage',
        'NetworkFirewallController@updateFirewall' => 'network.manage',
        'NetworkFirewallController@addFirewallRule' => 'network.manage',
        'NetworkFirewallController@deleteFirewallRule' => 'network.manage',
        'NetworkFirewallController@generateSshKey' => 'security.ssh_keys',
        'NetworkFirewallController@installSshKey' => 'security.ssh_keys',
        'SshKeysController@index' => 'security.ssh_keys',
        'SshKeysController@destroy' => 'security.ssh_keys',

        'ServerActivityController@index' => 'activity.view',
    ];

    public static function all(): array
    {
        $keys = [];
        foreach (self::GROUPS as $group) {
            $keys = array_merge($keys, array_keys($group['permissions']));
        }

        return $keys;
    }

    /**
     * Permission(s) required for the current request.
     *
     * @return null|string|string[] null = always allowed, 'owner' = owner only
     */
    public static function forRequest(Request $request): null|string|array
    {
        $uses = (string) ($request->route()?->getActionName() ?? '');
        $key = str_contains($uses, '@') ? class_basename(explode('@', $uses)[0]) . '@' . explode('@', $uses)[1] : $uses;

        if ($key === 'ServerController@updateState') {
            return match ((string) $request->input('state')) {
                'start', 'resume' => 'power.start',
                'restart', 'reset' => 'power.restart',
                default => 'power.stop',
            };
        }

        // Unknown routes are owner-only: new features are never exposed to subusers by accident.
        return array_key_exists($key, self::ROUTES) ? self::ROUTES[$key] : self::OWNER_ONLY;
    }

    public static function allows(array $granted, null|string|array $required): bool
    {
        if ($required === null) {
            return true;
        }
        if ($required === self::OWNER_ONLY) {
            return false;
        }

        foreach ((array) $required as $permission) {
            if (in_array($permission, $granted, true)) {
                return true;
            }
        }

        return false;
    }

    /** Permissions of $user on $server: ['*'] for owner/admin, the list for a subuser, null for no access. */
    public static function of(?User $user, Server $server): ?array
    {
        if (!$user) {
            return null;
        }
        if ($user->root_admin || $user->id === $server->user_id) {
            return ['*'];
        }

        $subuser = ServerSubuser::where('server_id', $server->id)->where('user_id', $user->id)->first();

        return $subuser ? array_values($subuser->permissions ?? []) : null;
    }
}

<?php

use Convoy\Http\Controllers\Admin\ImpersonationController;
use Convoy\Http\Controllers\Client;
use Convoy\Http\Middleware\Activity\ServerSubject;
use Convoy\Http\Middleware\Client\Server\AuthenticateServerAccess;
use Illuminate\Support\Facades\Route;

Route::post('/impersonate/stop', [ImpersonationController::class, 'stop']);
Route::get('/servers', [Client\IndexController::class, 'index']);

Route::prefix('/servers/{server}')->middleware(
    [ServerSubject::class, AuthenticateServerAccess::class],
)->group(function () {
    Route::get('/', [Client\Servers\ServerController::class, 'index'])->name('servers.show');
    Route::get('/details', [Client\Servers\ServerController::class, 'details']);
    Route::get('/os-info', [Client\Servers\FileManagerController::class, 'osInfo']);

    Route::get('/state', [Client\Servers\ServerController::class, 'getState']);
    Route::patch('/state', [Client\Servers\ServerController::class, 'updateState']);
    Route::get('/disk-usage', [Client\Servers\ServerController::class, 'diskUsage']);

    Route::post(
        '/create-console-session', [Client\Servers\ServerController::class, 'createConsoleSession'],
    );

    Route::prefix('/apps')->group(function () {
        Route::get('/', [Client\Servers\AppInstallerController::class, 'index']);
        Route::get('/status', [Client\Servers\AppInstallerController::class, 'status']);
        Route::post('/install', [Client\Servers\AppInstallerController::class, 'install']);
        Route::get('/jobs/{jobId}', [Client\Servers\AppInstallerController::class, 'jobStatus']);
        Route::get('/packages/search', [Client\Servers\AppInstallerController::class, 'searchPackages']);
        Route::post('/packages/action', [Client\Servers\AppInstallerController::class, 'packageAction']);
    });

    Route::prefix('/schedules')->group(function () {
        Route::get('/', [Client\Servers\ScheduleController::class, 'index']);
        Route::post('/', [Client\Servers\ScheduleController::class, 'store']);
        Route::put('/{schedule}', [Client\Servers\ScheduleController::class, 'update'])->whereNumber('schedule');
        Route::delete('/{schedule}', [Client\Servers\ScheduleController::class, 'destroy'])->whereNumber('schedule');
        Route::post('/{schedule}/run', [Client\Servers\ScheduleController::class, 'run'])->whereNumber('schedule');
        Route::post('/{schedule}/tasks', [Client\Servers\ScheduleController::class, 'storeTask'])->whereNumber('schedule');
        Route::put('/{schedule}/tasks/{task}', [Client\Servers\ScheduleController::class, 'updateTask'])->whereNumber(['schedule', 'task']);
        Route::delete('/{schedule}/tasks/{task}', [Client\Servers\ScheduleController::class, 'destroyTask'])->whereNumber(['schedule', 'task']);
    });

    Route::prefix('/users')->group(function () {
        Route::get('/', [Client\Servers\SubuserController::class, 'index']);
        Route::post('/', [Client\Servers\SubuserController::class, 'store']);
        Route::put('/{subuser}', [Client\Servers\SubuserController::class, 'update'])->whereNumber('subuser');
        Route::delete('/{subuser}', [Client\Servers\SubuserController::class, 'destroy'])->whereNumber('subuser');
        Route::post('/{subuser}/resend', [Client\Servers\SubuserController::class, 'resend'])->whereNumber('subuser');
    });

    Route::get('/activity', [Client\Servers\ServerActivityController::class, 'index']);

    Route::prefix('/files')->group(function () {
        Route::get('/list', [Client\Servers\FileManagerController::class, 'list']);
        Route::get('/read', [Client\Servers\FileManagerController::class, 'read']);
        Route::post('/write', [Client\Servers\FileManagerController::class, 'write']);
        Route::post('/create', [Client\Servers\FileManagerController::class, 'create']);
        Route::post('/rename', [Client\Servers\FileManagerController::class, 'rename']);
        Route::post('/delete', [Client\Servers\FileManagerController::class, 'delete']);
        Route::post('/upload', [Client\Servers\FileManagerController::class, 'upload']);
        Route::post('/upload/init', [Client\Servers\FileManagerController::class, 'uploadInit']);
        Route::post('/upload/chunk', [Client\Servers\FileManagerController::class, 'uploadChunk']);
        Route::post('/upload/complete', [Client\Servers\FileManagerController::class, 'uploadComplete']);
        Route::post('/upload/abort', [Client\Servers\FileManagerController::class, 'uploadAbort']);
        Route::get('/download', [Client\Servers\FileManagerController::class, 'download']);
    });

    Route::prefix('/backups')->group(function () {
        Route::get('/', [Client\Servers\BackupController::class, 'index']);
        Route::post('/', [Client\Servers\BackupController::class, 'store']);
        Route::post('/{backup}/restore', [Client\Servers\BackupController::class, 'restore']);
        Route::delete('/{backup}', [Client\Servers\BackupController::class, 'destroy']);
    });

    Route::prefix('/settings')->group(function () {
        Route::post('/rename', [Client\Servers\SettingsController::class, 'rename']);
        Route::get(
            '/template-groups', [Client\Servers\SettingsController::class, 'getTemplateGroups'],
        );
        Route::post('/reinstall', [Client\Servers\SettingsController::class, 'reinstall']);

        Route::get(
            '/hardware/boot-order', [Client\Servers\SettingsController::class, 'getBootOrder'],
        );
        Route::put(
            '/hardware/boot-order', [Client\Servers\SettingsController::class, 'updateBootOrder'],
        );

        Route::get('/hardware/isos', [Client\Servers\SettingsController::class, 'getMedia']);
        Route::post(
            '/hardware/isos/{iso}/mount', [Client\Servers\SettingsController::class, 'mountMedia'],
        );
        Route::post(
            '/hardware/isos/{iso}/unmount',
            [Client\Servers\SettingsController::class, 'unmountMedia'],
        );

        Route::get('/network', [Client\Servers\SettingsController::class, 'getNetworkSettings']);
        Route::put('/network', [Client\Servers\SettingsController::class, 'updateNetworkSettings']);
        Route::get('/network/firewall', [Client\Servers\NetworkFirewallController::class, 'getFirewall']);
        Route::put('/network/internet', [Client\Servers\NetworkFirewallController::class, 'updateInternet']);
        Route::put('/network/firewall', [Client\Servers\NetworkFirewallController::class, 'updateFirewall']);
        Route::post('/network/firewall/rules', [Client\Servers\NetworkFirewallController::class, 'addFirewallRule']);
        Route::delete('/network/firewall/rules/{pos}', [Client\Servers\NetworkFirewallController::class, 'deleteFirewallRule']);

        Route::get('/auth', [Client\Servers\SettingsController::class, 'getAuthSettings']);
        Route::put('/auth', [Client\Servers\SettingsController::class, 'updateAuthSettings']);
        Route::post('/auth/generate-ssh-key', [Client\Servers\NetworkFirewallController::class, 'generateSshKey']);
        Route::post('/auth/install-ssh-key', [Client\Servers\NetworkFirewallController::class, 'installSshKey']);
        Route::get('/auth/ssh-keys', [Client\Servers\SshKeysController::class, 'index']);
        Route::delete('/auth/ssh-keys', [Client\Servers\SshKeysController::class, 'destroy']);
    });
});

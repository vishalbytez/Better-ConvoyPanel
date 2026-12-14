<?php

namespace Convoy\Http\Controllers\Client\Servers;

use Convoy\Http\Controllers\ApiController;
use Convoy\Models\Server;
use Convoy\Services\Servers\AppInstallerService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

class AppInstallerController extends ApiController
{
    public function __construct(
        private AppInstallerService $installer,
    ) {
    }

    public function index(Request $request, Server $server): JsonResponse
    {
        return new JsonResponse([
            'data' => $this->installer->getCatalogForServer($server, $request->boolean('detect', true)),
        ]);
    }

    public function status(Request $request, Server $server): JsonResponse
    {
        return new JsonResponse([
            'data' => $this->installer->getDetection($server, $request->boolean('fresh')),
        ]);
    }

    public function install(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'app_id' => ['required', 'string', 'max:64'],
            'params' => ['nullable', 'array'],
        ]);

        $this->installer->forgetDetection($server);

        try {
            return new JsonResponse([
                'data' => $this->installer->startInstall(
                    $server,
                    $validated['app_id'],
                    is_array($validated['params'] ?? null) ? $validated['params'] : [],
                ),
            ]);
        } catch (Throwable $e) {
            return new JsonResponse([
                'errors' => [[
                    'code' => 'APP_INSTALL_ERROR',
                    'status' => '422',
                    'detail' => $e->getMessage(),
                ]],
            ], 422);
        }
    }

    public function jobStatus(Server $server, string $jobId): JsonResponse
    {
        try {
            return new JsonResponse([
                'data' => $this->installer->getJobStatus($server, $jobId),
            ]);
        } catch (Throwable $e) {
            return new JsonResponse([
                'errors' => [[
                    'code' => 'APP_JOB_ERROR',
                    'status' => '422',
                    'detail' => $e->getMessage(),
                ]],
            ], 422);
        }
    }

    public function searchPackages(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'manager' => ['required', 'in:apt,dnf,snap'],
            'q' => ['nullable', 'string', 'max:120'],
            'installed_only' => ['nullable', 'boolean'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:10', 'max:100'],
        ]);

        try {
            return new JsonResponse([
                'data' => $this->installer->searchPackages(
                    $server,
                    $validated['manager'],
                    (string) ($validated['q'] ?? ''),
                    (bool) ($validated['installed_only'] ?? false),
                    (int) ($validated['page'] ?? 1),
                    (int) ($validated['per_page'] ?? 50),
                ),
            ]);
        } catch (Throwable $e) {
            return new JsonResponse([
                'errors' => [['detail' => $e->getMessage()]],
            ], 422);
        }
    }

    public function packageAction(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'manager' => ['required', 'in:apt,dnf,snap'],
            'action' => ['required', 'in:install,remove,update,install_snapd'],
            'package' => ['nullable', 'string', 'max:128'],
        ]);

        $this->installer->forgetDetection($server);

        try {
            return new JsonResponse([
                'data' => $this->installer->startPackageAction(
                    $server,
                    $validated['manager'],
                    $validated['action'],
                    (string) ($validated['package'] ?? ''),
                ),
            ]);
        } catch (Throwable $e) {
            return new JsonResponse([
                'errors' => [['detail' => $e->getMessage()]],
            ], 422);
        }
    }
}

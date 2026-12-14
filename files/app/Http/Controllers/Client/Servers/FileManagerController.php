<?php

namespace Convoy\Http\Controllers\Client\Servers;

use Convoy\Http\Controllers\ApiController;
use Convoy\Models\Server;
use Convoy\Services\Servers\GuestFileManagerService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

class FileManagerController extends ApiController
{
    public function __construct(
        private GuestFileManagerService $fileManager,
    ) {
    }

    public function osInfo(Server $server): JsonResponse
    {
        return new JsonResponse([
            'data' => $this->fileManager->getOsInfo($server),
        ]);
    }

    public function list(Request $request, Server $server): JsonResponse
    {
        $path = $request->query('path');

        try {
            return new JsonResponse([
                'data' => $this->fileManager->listDirectory($server, is_string($path) ? $path : null),
            ]);
        } catch (Throwable $e) {
            return $this->errorResponse($e->getMessage());
        }
    }

    public function read(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'path' => ['required', 'string', 'max:2048'],
            'offset' => ['nullable', 'integer', 'min:0'],
            'length' => ['nullable', 'integer', 'min:4096', 'max:524288'],
        ]);

        try {
            if ($request->has('offset')) {
                $data = $this->fileManager->readFileChunk(
                    $server,
                    $validated['path'],
                    (int) ($validated['offset'] ?? 0),
                    (int) ($validated['length'] ?? 262144),
                );
            } else {
                $data = $this->fileManager->readFile($server, $validated['path']);
                if (!empty($data['too_large'])) {
                    $data = $this->fileManager->readFileChunk($server, $validated['path'], 0, 262144);
                }
            }

            return new JsonResponse(['data' => $data]);
        } catch (Throwable $e) {
            return $this->errorResponse($e->getMessage());
        }
    }

    public function write(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'path' => ['required', 'string', 'max:2048'],
            'content' => ['present', 'nullable', 'string'],
        ]);

        try {
            $this->fileManager->writeFile($server, $validated['path'], (string) ($validated['content'] ?? ''));

            return new JsonResponse([
                'data' => ['saved' => true, 'path' => $validated['path']],
            ]);
        } catch (Throwable $e) {
            return $this->errorResponse($e->getMessage());
        }
    }

    public function create(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'path' => ['required', 'string', 'max:2048'],
            'type' => ['required', 'in:file,directory'],
        ]);

        try {
            return new JsonResponse([
                'data' => $this->fileManager->createEntry($server, $validated['path'], $validated['type']),
            ]);
        } catch (Throwable $e) {
            return $this->errorResponse($e->getMessage());
        }
    }

    public function rename(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'from' => ['required', 'string', 'max:2048'],
            'to' => ['required', 'string', 'max:2048'],
        ]);

        try {
            return new JsonResponse([
                'data' => $this->fileManager->renameEntry($server, $validated['from'], $validated['to']),
            ]);
        } catch (Throwable $e) {
            return $this->errorResponse($e->getMessage());
        }
    }

    public function delete(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'paths' => ['required', 'array', 'min:1'],
            'paths.*' => ['required', 'string', 'max:2048'],
        ]);

        try {
            $this->fileManager->deleteEntries($server, $validated['paths']);

            return new JsonResponse([
                'data' => ['deleted' => count($validated['paths'])],
            ]);
        } catch (Throwable $e) {
            return $this->errorResponse($e->getMessage());
        }
    }

    public function upload(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'directory' => ['required', 'string', 'max:2048'],
            'file' => ['required', 'file', 'max:20480'],
        ]);

        $uploaded = $request->file('file');
        $filename = basename($uploaded->getClientOriginalName());
        $dir = rtrim($validated['directory'], '/\\');
        $sep = str_contains($dir, '\\') || preg_match('/^[A-Za-z]:/', $dir) ? '\\' : '/';
        $target = ($dir === '' ? $sep : $dir . $sep) . $filename;

        try {
            $bytes = file_get_contents($uploaded->getRealPath());
            $this->fileManager->writeFile($server, $target, $bytes === false ? '' : $bytes);

            return new JsonResponse([
                'data' => ['uploaded' => true, 'path' => $target, 'name' => $filename],
            ]);
        } catch (Throwable $e) {
            return $this->errorResponse($e->getMessage());
        }
    }

    public function uploadInit(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'directory' => ['required', 'string', 'max:2048'],
            'filename' => ['required', 'string', 'max:512'],
            'total_size' => ['required', 'integer', 'min:0', 'max:10737418240'],
        ]);

        try {
            return new JsonResponse([
                'data' => $this->fileManager->initChunkedUpload(
                    $server,
                    $validated['directory'],
                    $validated['filename'],
                    (int) $validated['total_size'],
                ),
            ]);
        } catch (Throwable $e) {
            return $this->errorResponse($e->getMessage());
        }
    }

    public function uploadChunk(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'tmp_path' => ['required', 'string', 'max:2048'],
            'chunk' => ['required', 'file', 'max:16384'],
        ]);

        try {
            $bytes = file_get_contents($request->file('chunk')->getRealPath());
            $this->fileManager->appendUploadChunk($server, $validated['tmp_path'], $bytes === false ? '' : $bytes);

            return new JsonResponse(['data' => ['ok' => true]]);
        } catch (Throwable $e) {
            return $this->errorResponse($e->getMessage());
        }
    }

    public function uploadComplete(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'tmp_path' => ['required', 'string', 'max:2048'],
            'target_path' => ['required', 'string', 'max:2048'],
        ]);

        try {
            $this->fileManager->completeChunkedUpload($server, $validated['tmp_path'], $validated['target_path']);

            return new JsonResponse(['data' => ['uploaded' => true, 'path' => $validated['target_path']]]);
        } catch (Throwable $e) {
            return $this->errorResponse($e->getMessage());
        }
    }

    public function uploadAbort(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'tmp_path' => ['required', 'string', 'max:2048'],
        ]);

        try {
            $this->fileManager->abortChunkedUpload($server, $validated['tmp_path']);

            return new JsonResponse(['data' => ['aborted' => true]]);
        } catch (Throwable $e) {
            return $this->errorResponse($e->getMessage());
        }
    }

    public function download(Request $request, Server $server): Response
    {
        $validated = $request->validate([
            'path' => ['required', 'string', 'max:2048'],
        ]);

        try {
            $streamInfo = $this->fileManager->streamFile($server, $validated['path'], function (string $chunk) {
                echo $chunk;
                if (ob_get_level() > 0) {
                    @ob_flush();
                }
                flush();
            });

            return response()->streamDownload($streamInfo['stream'], $streamInfo['name'], [
                'Content-Type' => 'application/octet-stream',
                'Content-Length' => (string) $streamInfo['size'],
            ]);
        } catch (Throwable $e) {
            return $this->errorResponse($e->getMessage());
        }
    }

    private function errorResponse(string $message): JsonResponse
    {
        $isOffline = str_contains(strtolower($message), 'guest agent')
            || str_contains(strtolower($message), 'powered off');

        return new JsonResponse([
            'errors' => [[
                'code' => $isOffline ? 'GUEST_AGENT_UNAVAILABLE' : 'FILE_MANAGER_ERROR',
                'status' => $isOffline ? '503' : '422',
                'detail' => $message,
            ]],
        ], $isOffline ? 503 : 422);
    }
}

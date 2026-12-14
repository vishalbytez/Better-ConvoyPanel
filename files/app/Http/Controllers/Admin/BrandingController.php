<?php

namespace Convoy\Http\Controllers\Admin;

use Convoy\Http\Controllers\ApiController;
use Convoy\Services\Settings\BrandingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;

class BrandingController extends ApiController
{
    public function index(): JsonResponse
    {
        return new JsonResponse(['data' => $this->payload()]);
    }

    public function update(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:60'],
            'website_url' => ['nullable', 'url', 'max:255'],
        ]);

        BrandingService::save([
            'name' => trim($validated['name']),
            'website_url' => (string) ($validated['website_url'] ?? ''),
        ]);

        $this->audit($request, 'settings.branding_updated', 'Branding updated (name: "' . trim($validated['name']) . '")');

        return new JsonResponse(['data' => $this->payload()]);
    }

    public function uploadLogo(Request $request): JsonResponse
    {
        $request->validate([
            'logo' => ['required', 'file', 'max:2048', 'mimes:png,jpg,jpeg,webp,svg,gif,ico'],
        ]);

        $file = $request->file('logo');
        $ext = strtolower($file->getClientOriginalExtension() ?: $file->extension());
        $dir = public_path('branding');
        File::ensureDirectoryExists($dir);

        $name = 'logo-' . Str::lower(Str::random(10)) . '.' . $ext;
        $file->move($dir, $name);

        $this->deleteOldLogo();
        BrandingService::save(['logo_url' => '/branding/' . $name]);

        $this->audit($request, 'settings.logo_updated', 'Panel logo updated');

        return new JsonResponse(['data' => $this->payload()]);
    }

    public function resetLogo(Request $request): JsonResponse
    {
        $this->deleteOldLogo();
        BrandingService::save(['logo_url' => '']);

        $this->audit($request, 'settings.logo_reset', 'Panel logo reset to default');

        return new JsonResponse(['data' => $this->payload()]);
    }

    private function deleteOldLogo(): void
    {
        $current = BrandingService::get()['logo_url'];
        if (str_starts_with($current, '/branding/')) {
            $path = public_path(ltrim($current, '/'));
            if (File::exists($path)) {
                File::delete($path);
            }
        }
    }

    private function payload(): array
    {
        $b = BrandingService::get();

        return $b + [
            'is_default_logo' => $b['logo_url'] === BrandingService::DEFAULTS['logo_url'],
            'defaults' => BrandingService::DEFAULTS,
        ];
    }

    private function audit(Request $request, string $action, string $description): void
    {
        try {
            \Convoy\Services\Audit\AuditLogger::log($action, $description, $request->user(), ['subject_type' => 'Settings', 'subject_label' => 'Branding', 'status_code' => 200]);
        } catch (\Throwable) {
        }
    }
}

<?php

namespace Convoy\Http\Controllers\Admin;

use Convoy\Http\Controllers\ApiController;
use Convoy\Services\Settings\RecaptchaService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class RecaptchaSettingsController extends ApiController
{
    public function index(): JsonResponse
    {
        return new JsonResponse(['data' => $this->payload()]);
    }

    public function update(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'enabled' => ['required', 'boolean'],
            'site_key' => ['required', 'string', 'max:255'],
            'secret_key' => ['nullable', 'string', 'max:255'],
        ]);

        RecaptchaService::save(
            (bool) $validated['enabled'],
            $validated['site_key'],
            $validated['secret_key'] ?? null,
        );

        try {
            \Convoy\Services\Audit\AuditLogger::log(
                'settings.recaptcha_updated',
                'reCAPTCHA ' . ($validated['enabled'] ? 'enabled' : 'disabled') . ' on auth screens',
                $request->user(),
                ['subject_type' => 'Settings', 'subject_label' => 'reCAPTCHA', 'status_code' => 200],
            );
        } catch (\Throwable) {
        }

        return new JsonResponse(['data' => $this->payload()]);
    }

    private function payload(): array
    {
        $c = RecaptchaService::get();

        return [
            'enabled' => $c['enabled'],
            'site_key' => $c['site_key'],
            'has_secret_key' => $c['secret_key'] !== '',
            'using_shipped_keys' => RecaptchaService::usingShippedKeys(),
        ];
    }
}

<?php

namespace Convoy\Services\Settings;

use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;

/**
 * Google invisible reCAPTCHA (v2) for the auth screens.
 * Stored in storage/app/recaptcha.json; the secret key is encrypted with APP_KEY.
 */
class RecaptchaService
{
    // Keys shipped with the panel (Google's public test keys: they work on any domain
    // but always pass, so they give no real protection).
    public const SHIPPED_SITE_KEY = '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI';
    public const SHIPPED_SECRET_KEY = '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe';

    /** POST paths that require a token when enabled. */
    public const PROTECTED_PATHS = ['login', 'forgot-password'];

    private static ?array $cache = null;

    public static function path(): string
    {
        return storage_path('app/recaptcha.json');
    }

    public static function get(): array
    {
        if (self::$cache !== null) {
            return self::$cache;
        }

        $raw = File::exists(self::path()) ? (json_decode((string) File::get(self::path()), true) ?: []) : [];

        $secret = self::SHIPPED_SECRET_KEY;
        if (!empty($raw['secret_key'])) {
            try {
                $secret = Crypt::decryptString($raw['secret_key']);
            } catch (\Throwable) {
            }
        }

        return self::$cache = [
            'enabled' => (bool) ($raw['enabled'] ?? false),
            'site_key' => !empty($raw['site_key']) ? (string) $raw['site_key'] : self::SHIPPED_SITE_KEY,
            'secret_key' => $secret,
        ];
    }

    public static function usingShippedKeys(): bool
    {
        $c = self::get();

        return $c['site_key'] === self::SHIPPED_SITE_KEY || $c['secret_key'] === self::SHIPPED_SECRET_KEY;
    }

    /** Safe to send to the browser. */
    public static function publicConfig(): array
    {
        $c = self::get();

        return ['enabled' => $c['enabled'], 'site_key' => $c['site_key']];
    }

    public static function save(bool $enabled, string $siteKey, ?string $secretKey): array
    {
        $raw = File::exists(self::path()) ? (json_decode((string) File::get(self::path()), true) ?: []) : [];

        $raw['enabled'] = $enabled;
        $raw['site_key'] = trim($siteKey);
        if ($secretKey !== null && trim($secretKey) !== '') {
            $raw['secret_key'] = Crypt::encryptString(trim($secretKey));
        }

        File::put(self::path(), json_encode($raw, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
        @chmod(self::path(), 0640);
        self::$cache = null;

        return self::get();
    }

    /** Returns null when valid, otherwise an error message. */
    public static function verify(?string $token, ?string $ip = null): ?string
    {
        if (!$token) {
            return 'Please complete the reCAPTCHA verification and try again.';
        }

        try {
            $res = Http::asForm()->timeout(10)->post('https://www.google.com/recaptcha/api/siteverify', array_filter([
                'secret' => self::get()['secret_key'],
                'response' => $token,
                'remoteip' => $ip,
            ]));
        } catch (\Throwable $e) {
            report($e);

            return 'Could not reach the reCAPTCHA service. Please try again.';
        }

        if (!$res->ok() || !$res->json('success')) {
            $codes = implode(', ', (array) $res->json('error-codes', []));
            \Illuminate\Support\Facades\Log::info('reCAPTCHA verification failed', ['codes' => $codes]);

            return 'reCAPTCHA verification failed. Please refresh the page and try again.';
        }

        return null;
    }
}

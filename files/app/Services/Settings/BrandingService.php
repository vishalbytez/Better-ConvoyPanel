<?php

namespace Convoy\Services\Settings;

use Illuminate\Support\Facades\File;

/**
 * Panel branding (company name, logo, website), stored in storage/app/branding.json.
 * Uploaded logos are written to public/branding/.
 */
class BrandingService
{
    public const DEFAULTS = [
        'name' => 'Convoy',
        'logo_url' => '/favicon.svg',
        'website_url' => 'https://convoypanel.com',
    ];

    private static ?array $cache = null;

    public static function path(): string
    {
        return storage_path('app/branding.json');
    }

    public static function get(): array
    {
        if (self::$cache !== null) {
            return self::$cache;
        }

        $data = [];
        if (File::exists(self::path())) {
            $data = json_decode((string) File::get(self::path()), true) ?: [];
        }

        $out = self::DEFAULTS;
        foreach (array_keys(self::DEFAULTS) as $key) {
            if (isset($data[$key]) && is_string($data[$key]) && trim($data[$key]) !== '') {
                $out[$key] = $data[$key];
            }
        }

        return self::$cache = $out;
    }

    public static function save(array $values): array
    {
        $current = File::exists(self::path())
            ? (json_decode((string) File::get(self::path()), true) ?: [])
            : [];

        $next = array_merge($current, array_intersect_key($values, self::DEFAULTS));
        File::put(self::path(), json_encode($next, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
        self::$cache = null;

        return self::get();
    }
}

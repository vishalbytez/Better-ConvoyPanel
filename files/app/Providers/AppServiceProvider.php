<?php

namespace Convoy\Providers;

use Laravel\Sanctum\Sanctum;
use Convoy\Models\PersonalAccessToken;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Sanctum::usePersonalAccessTokenModel(PersonalAccessToken::class);

        $this->applyMailSettingsFromEnvFile();
    }

    /**
     * Docker loads .env into the container environment only when the container
     * is created, and those variables win over the file. Mail settings are
     * edited live from Admin → Mail / SMTP, so read them from the file itself.
     */
    private function applyMailSettingsFromEnvFile(): void
    {
        try {
            $path = base_path('.env');
            if (!is_readable($path)) {
                return;
            }
            $env = \Dotenv\Dotenv::parse((string) file_get_contents($path));
        } catch (\Throwable) {
            return;
        }

        $value = function (string $key) use ($env) {
            if (!array_key_exists($key, $env)) {
                return '__missing__';
            }
            $v = $env[$key];

            return ($v === 'null' || $v === '') ? null : $v;
        };

        $map = [
            'MAIL_MAILER' => 'mail.default',
            'MAIL_HOST' => 'mail.mailers.smtp.host',
            'MAIL_PORT' => 'mail.mailers.smtp.port',
            'MAIL_ENCRYPTION' => 'mail.mailers.smtp.encryption',
            'MAIL_USERNAME' => 'mail.mailers.smtp.username',
            'MAIL_PASSWORD' => 'mail.mailers.smtp.password',
            'MAIL_FROM_ADDRESS' => 'mail.from.address',
            'MAIL_FROM_NAME' => 'mail.from.name',
        ];

        foreach ($map as $key => $configKey) {
            $v = $value($key);
            if ($v === '__missing__') {
                continue;
            }
            if ($key === 'MAIL_PORT' && $v !== null) {
                $v = (int) $v;
            }
            if ($key === 'MAIL_FROM_NAME' && ($v === null || $v === '${APP_NAME}')) {
                $v = config('app.name');
            }
            if ($key === 'MAIL_MAILER' && $v === null) {
                continue;
            }
            config([$configKey => $v]);
        }
    }
}

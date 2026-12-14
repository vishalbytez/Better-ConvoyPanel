<?php

namespace Convoy\Http\Middleware\Auth;

use Closure;
use Convoy\Services\Notifications\NotificationMailer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Rate limits the password reset endpoints by IP and by email address.
 */
class ThrottlePasswordReset
{
    public function handle(Request $request, Closure $next): Response
    {
        if (!$request->isMethod('POST')) {
            return $next($request);
        }

        $path = trim($request->path(), '/');
        $ip = NotificationMailer::clientIp();
        $email = Str::lower(trim((string) $request->input('email')));

        $limits = match ($path) {
            // 5 per 10 min per IP, 3 per hour per email address
            'forgot-password' => [
                ["pwreset:ip:{$ip}", 5, 600],
                ["pwreset:email:" . sha1($email), 3, 3600],
            ],
            // guessing tokens: 10 per 10 min per IP
            'reset-password' => [
                ["pwreset-submit:ip:{$ip}", 10, 600],
            ],
            default => [],
        };

        foreach ($limits as [$key, $max, $decay]) {
            if (RateLimiter::tooManyAttempts($key, $max)) {
                $seconds = RateLimiter::availableIn($key);

                return new JsonResponse([
                    'message' => 'Too many attempts. Please try again in ' . max(1, (int) ceil($seconds / 60)) . ' minute(s).',
                ], 429, ['Retry-After' => $seconds]);
            }
        }

        foreach ($limits as [$key, , $decay]) {
            RateLimiter::hit($key, $decay);
        }

        return $next($request);
    }
}

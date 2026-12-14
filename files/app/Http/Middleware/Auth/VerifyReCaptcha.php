<?php

namespace Convoy\Http\Middleware\Auth;

use Closure;
use Convoy\Services\Settings\RecaptchaService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Requires a valid Google reCAPTCHA token on the login and forgot-password
 * endpoints when reCAPTCHA is enabled in Admin → Settings.
 */
class VerifyReCaptcha
{
    public function handle(Request $request, Closure $next): Response
    {
        if (!$request->isMethod('POST') || !in_array(trim($request->path(), '/'), RecaptchaService::PROTECTED_PATHS, true)) {
            return $next($request);
        }

        if (!RecaptchaService::get()['enabled']) {
            return $next($request);
        }

        $error = RecaptchaService::verify(
            $request->input('g-recaptcha-response'),
            $request->ip(),
        );

        if ($error !== null) {
            return new JsonResponse([
                'message' => $error,
                'errors' => [['code' => 'RecaptchaFailed', 'status' => '400', 'detail' => $error]],
            ], 400);
        }

        return $next($request);
    }
}

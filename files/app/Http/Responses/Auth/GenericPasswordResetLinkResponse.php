<?php

namespace Convoy\Http\Responses\Auth;

use Illuminate\Http\JsonResponse;
use Laravel\Fortify\Contracts\FailedPasswordResetLinkRequestResponse;
use Laravel\Fortify\Contracts\SuccessfulPasswordResetLinkRequestResponse;

/**
 * Same response whether or not the email exists (or is throttled), so the
 * forgot-password form can't be used to discover registered accounts.
 */
class GenericPasswordResetLinkResponse implements FailedPasswordResetLinkRequestResponse, SuccessfulPasswordResetLinkRequestResponse
{
    public function __construct(protected string $status = '')
    {
    }

    public function toResponse($request)
    {
        return new JsonResponse([
            'message' => 'If an account exists for that email address, a password reset link has been sent. The link expires in ' . config('auth.passwords.users.expire', 60) . ' minutes.',
        ], 200);
    }
}

<?php

namespace Convoy\Http\Controllers\Auth;

use Convoy\Actions\Fortify\PasswordValidationRules;
use Convoy\Http\Controllers\Controller;
use Convoy\Models\UserInvite;
use Convoy\Services\Audit\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

/** Account setup for users invited as subusers (link valid 24 hours, single use). */
class InviteController extends Controller
{
    use PasswordValidationRules;

    public function show(Request $request, string $token): JsonResponse
    {
        $invite = UserInvite::findValid($token, (string) $request->query('email'));
        if (!$invite) {
            return $this->invalid();
        }

        return new JsonResponse([
            'data' => [
                'email' => $invite->user->email,
                'name' => $invite->user->name,
                'invited_by' => $invite->inviter?->name ?: $invite->inviter?->email,
                'server' => $invite->server?->name,
                'expires_at' => $invite->expires_at->toIso8601String(),
            ],
        ]);
    }

    public function accept(Request $request, string $token): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email'],
            'name' => ['required', 'string', 'min:2', 'max:60'],
            'password' => $this->passwordRules(),
        ]);

        $invite = UserInvite::findValid($token, $validated['email']);
        if (!$invite) {
            return $this->invalid();
        }

        $user = $invite->user;

        DB::transaction(function () use ($invite, $user, $validated) {
            $user->forceFill([
                'name' => trim($validated['name']),
                'password' => Hash::make($validated['password']),
                'email_verified_at' => $user->email_verified_at ?? now(),
            ])->save();

            $invite->forceFill(['used_at' => now()])->save();
            UserInvite::where('user_id', $user->id)->whereNull('used_at')->delete();
        });

        AuditLogger::log('auth.invite_accepted', "Invited user {$user->email} set up their account", $user, [
            'actor_type' => 'user',
            'subject_type' => 'User',
            'subject_label' => $user->email,
            'server_id' => $invite->server_id,
            'status_code' => 200,
        ]);

        // Sign the new user straight in.
        Auth::guard('web')->login($user);
        $request->session()->regenerate();

        return new JsonResponse(['data' => ['redirect' => $invite->server ? "/servers/{$invite->server->uuid_short}" : '/']]);
    }

    private function invalid(): JsonResponse
    {
        return new JsonResponse([
            'errors' => [[
                'code' => 'InvalidInvite',
                'status' => '404',
                'detail' => 'This invitation link is invalid, already used or has expired (links are valid for 24 hours). Ask the server owner to invite you again, or use "Forgot password" on the login page.',
            ]],
        ], 404);
    }
}

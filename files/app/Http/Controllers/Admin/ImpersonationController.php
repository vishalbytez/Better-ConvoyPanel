<?php

namespace Convoy\Http\Controllers\Admin;

use Convoy\Http\Controllers\ApiController;
use Convoy\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class ImpersonationController extends ApiController
{
    public function start(Request $request, User $user): JsonResponse
    {
        $admin = $request->user();
        if (!$admin || !$admin->root_admin) {
            return new JsonResponse(['message' => 'Forbidden.'], 403);
        }

        if (!$request->session()->has('impersonator_id')) {
            $request->session()->put('impersonator_id', $admin->id);
            $request->session()->put('impersonator_name', $admin->name);
        }

        Auth::login($user);
        $request->session()->put(
            'password_hash_' . Auth::getDefaultDriver(),
            $user->getAuthPassword()
        );
        $request->session()->regenerateToken();

        $redirect = (string) $request->input('redirect', '/');
        if (!str_starts_with($redirect, '/')) {
            $redirect = '/';
        }

        return new JsonResponse(['data' => ['redirect' => $redirect]]);
    }

    public function stop(Request $request): JsonResponse
    {
        $impersonatorId = $request->session()->pull('impersonator_id');
        $request->session()->forget('impersonator_name');

        if (!$impersonatorId) {
            return new JsonResponse(['message' => 'Not currently impersonating.'], 400);
        }

        $admin = User::find($impersonatorId);
        if (!$admin || !$admin->root_admin) {
            return new JsonResponse(['message' => 'Original admin account is invalid.'], 403);
        }

        Auth::login($admin);
        $request->session()->put(
            'password_hash_' . Auth::getDefaultDriver(),
            $admin->getAuthPassword()
        );
        $request->session()->regenerateToken();

        return new JsonResponse(['data' => ['redirect' => '/admin/users']]);
    }
}

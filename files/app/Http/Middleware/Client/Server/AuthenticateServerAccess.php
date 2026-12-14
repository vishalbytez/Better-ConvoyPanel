<?php

namespace Convoy\Http\Middleware\Client\Server;

use Closure;
use Convoy\Models\Server;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use Convoy\Exceptions\Http\Server\ServerStatusConflictException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class AuthenticateServerAccess
{
    /**
     * Routes that this middleware should not apply to if the user is an admin.
     */
    protected array $except = [];

    /**
     * Handle an incoming request.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        $server = $request->route()->parameter('server');

        if (! $server instanceof Server) {
            throw new NotFoundHttpException('Server not found');
        }

        if ($user->id !== $server->user_id && ! $user->root_admin) {
            // Subusers: access only with the permission this route requires.
            $granted = \Convoy\Services\Subusers\Permissions::of($user, $server);
            if ($granted === null) {
                throw new NotFoundHttpException('Server not found');
            }

            $required = \Convoy\Services\Subusers\Permissions::forRequest($request);
            if (! \Convoy\Services\Subusers\Permissions::allows($granted, $required)) {
                throw new \Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException(
                    'You do not have permission to do this on this server. Ask the server owner for access.',
                );
            }

            $request->attributes->set('is_subuser', true);
        }

        try {
            $server->validateCurrentState();
        } catch (ServerStatusConflictException $exception) {
            if ($request->routeIs('client.servers.show')) {
                return $next($request);
            }

            throw $exception;
        }

        return $next($request);
    }
}

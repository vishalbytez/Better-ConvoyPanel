<?php

namespace Convoy\Policies;

use Convoy\Models\Server;
use Convoy\Models\User;

class BackupPolicy
{
    public function before(User $user, string $ability, Server $server,
    ): ?bool
    {
        if ($user->root_admin || $user->id === $server->user_id) {
            return true;
        }

        // Subusers reach here only through AuthenticateServerAccess, which has
        // already checked the permission required by the route.
        if (\Convoy\Models\ServerSubuser::where('server_id', $server->id)->where('user_id', $user->id)->exists()) {
            return true;
        }

        return null;
    }

    /**
     * This is a horrendous hack to avoid Laravel's "smart" behavior that does
     * not call the before() function if there isn't a function matching the
     * policy permission.
     */
    public function __call(string $name, mixed $arguments)
    {
        // do nothing
    }
}

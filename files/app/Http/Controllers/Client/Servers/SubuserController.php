<?php

namespace Convoy\Http\Controllers\Client\Servers;

use Convoy\Http\Controllers\ApiController;
use Convoy\Models\Server;
use Convoy\Models\ServerSubuser;
use Convoy\Models\User;
use Convoy\Services\Notifications\NotificationMailer;
use Convoy\Services\Subusers\Permissions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Server owners share access to their server with other people (subusers).
 * Only the owner (or an administrator) can reach these routes: Permissions
 * maps this controller to "owner".
 */
class SubuserController extends ApiController
{
    private const MAX_SUBUSERS = 20;

    public function index(Server $server): JsonResponse
    {
        $subusers = ServerSubuser::with('user:id,name,email')
            ->where('server_id', $server->id)
            ->orderBy('id')
            ->get()
            ->map(fn (ServerSubuser $s) => $this->present($s));

        return new JsonResponse([
            'data' => $subusers,
            'meta' => [
                'groups' => Permissions::GROUPS,
                'max' => self::MAX_SUBUSERS,
            ],
        ]);
    }

    public function store(Request $request, Server $server): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email:rfc', 'max:191'],
            'permissions' => ['required', 'array', 'min:1'],
            'permissions.*' => ['string', Rule::in(Permissions::all())],
        ]);

        $key = 'subuser-invite:' . $request->user()->id;
        if (RateLimiter::tooManyAttempts($key, 10)) {
            throw ValidationException::withMessages(['email' => 'Too many invitations. Please try again in a few minutes.']);
        }
        RateLimiter::hit($key, 600);

        if (ServerSubuser::where('server_id', $server->id)->count() >= self::MAX_SUBUSERS) {
            throw ValidationException::withMessages(['email' => 'A server can have at most ' . self::MAX_SUBUSERS . ' users.']);
        }

        $email = Str::lower(trim($validated['email']));
        $server->loadMissing('user');

        if ($server->user && Str::lower($server->user->email) === $email) {
            throw ValidationException::withMessages(['email' => 'This is the owner of the server.']);
        }

        $user = User::whereRaw('LOWER(email) = ?', [$email])->first();

        if ($user?->root_admin) {
            throw ValidationException::withMessages(['email' => 'This account already has access to every server.']);
        }
        if ($user && ServerSubuser::where('server_id', $server->id)->where('user_id', $user->id)->exists()) {
            throw ValidationException::withMessages(['email' => 'This user already has access. Edit their permissions instead.']);
        }

        // Invited before but never finished setup: send a fresh setup link instead of "shared" email.
        $isNew = $user !== null && \Convoy\Models\UserInvite::pendingFor($user);
        if (!$user) {
            $isNew = true;
            $user = User::create([
                'name' => Str::limit(Str::before($email, '@'), 60, ''),
                'email' => $email,
                // Unusable random password: the invite email has a link to set one.
                'password' => Hash::make(Str::random(64)),
                'root_admin' => false,
            ]);
        }

        $permissions = array_values(array_unique($validated['permissions']));

        $subuser = ServerSubuser::create([
            'server_id' => $server->id,
            'user_id' => $user->id,
            'permissions' => $permissions,
            'created_by' => $request->user()->id,
        ]);

        $this->notify($server, $user, $request->user(), $permissions, $isNew);

        return new JsonResponse(['data' => $this->present($subuser->load('user:id,name,email'))], 201);
    }

    public function update(Request $request, Server $server, int $subuser): JsonResponse
    {
        $validated = $request->validate([
            'permissions' => ['required', 'array', 'min:1'],
            'permissions.*' => ['string', Rule::in(Permissions::all())],
        ]);

        $model = ServerSubuser::where('server_id', $server->id)->findOrFail($subuser);
        $model->update(['permissions' => array_values(array_unique($validated['permissions']))]);

        return new JsonResponse(['data' => $this->present($model->load('user:id,name,email'))]);
    }

    public function destroy(Server $server, int $subuser): JsonResponse
    {
        $model = ServerSubuser::with('user')->where('server_id', $server->id)->findOrFail($subuser);
        $user = $model->user;
        $model->delete();

        // An invited account that was never set up and has no other access is just a placeholder: remove it.
        if ($user && !$user->root_admin && $this->inviteStatus($user) !== 'accepted'
            && !ServerSubuser::where('user_id', $user->id)->exists()
            && !Server::where('user_id', $user->id)->exists()) {
            $user->tokens()->delete();
            $user->delete();
        }

        return new JsonResponse([], 204);
    }

    /** Send a new 24-hour setup link to a subuser who has not accepted yet. */
    public function resend(Request $request, Server $server, int $subuser): JsonResponse
    {
        $model = ServerSubuser::with('user')->where('server_id', $server->id)->findOrFail($subuser);

        if ($this->inviteStatus($model->user) === 'accepted') {
            throw ValidationException::withMessages(['email' => 'This user has already accepted the invitation.']);
        }

        $key = 'subuser-resend:' . $model->id;
        if (RateLimiter::tooManyAttempts($key, 3)) {
            throw ValidationException::withMessages(['email' => 'Too many invitations sent. Please try again later.']);
        }
        RateLimiter::hit($key, 3600);

        $this->notify($server, $model->user, $request->user(), $model->permissions ?? [], true);

        return new JsonResponse(['data' => $this->present($model->fresh('user'))]);
    }

    /** accepted | pending (link still valid) | not_accepted (link expired). */
    private function inviteStatus(?User $user): string
    {
        if (!$user) {
            return 'not_accepted';
        }

        $invites = \Convoy\Models\UserInvite::where('user_id', $user->id)->get(['used_at', 'expires_at']);

        // Existing accounts added directly, or invites that were completed.
        if ($invites->isEmpty() || $invites->contains(fn ($i) => $i->used_at !== null)) {
            return 'accepted';
        }

        return $invites->contains(fn ($i) => $i->expires_at->isFuture()) ? 'pending' : 'not_accepted';
    }

    private function present(ServerSubuser $s): array
    {
        return [
            'id' => $s->id,
            'user' => [
                'name' => $s->user?->name,
                'email' => $s->user?->email,
            ],
            'permissions' => array_values($s->permissions ?? []),
            'status' => $this->inviteStatus($s->user),
            'invite_expires_at' => \Convoy\Models\UserInvite::where('user_id', $s->user_id)->whereNull('used_at')->max('expires_at'),
            'created_at' => $s->created_at?->toIso8601String(),
        ];
    }

    private function notify(Server $server, User $user, User $owner, array $permissions, bool $isNew): void
    {
        $mailer = app(NotificationMailer::class);

        $groups = [];
        foreach (Permissions::GROUPS as $group) {
            if (array_intersect(array_keys($group['permissions']), $permissions)) {
                $groups[] = $group['label'];
            }
        }

        $vars = $mailer->serverVars($server) + [
            'owner_name' => (string) ($owner->name ?: $owner->email),
            'owner_email' => (string) $owner->email,
            'permissions_list' => implode(', ', $groups),
        ];

        if ($isNew) {
            [, $secret] = \Convoy\Models\UserInvite::issue($user, $owner, $server);
            $vars['setup_url'] = rtrim((string) config('app.url'), '/') . '/auth/invite/' . $secret
                . '?email=' . rawurlencode($user->email);
            $vars['expires'] = \Convoy\Models\UserInvite::VALID_HOURS . ' hours';
            $mailer->send('subuser_invite', $user, $vars);
        } else {
            $mailer->send('server_shared', $user, $vars);
        }
    }
}

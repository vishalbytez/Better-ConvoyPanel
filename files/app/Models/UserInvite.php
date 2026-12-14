<?php

namespace Convoy\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

class UserInvite extends Model
{
    public const VALID_HOURS = 24;

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected $casts = [
        'expires_at' => 'datetime',
        'used_at' => 'datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function inviter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'invited_by');
    }

    public function server(): BelongsTo
    {
        return $this->belongsTo(Server::class);
    }

    /** Create an invite and return [invite, plain secret]. Older unused invites for the user are revoked. */
    public static function issue(User $user, ?User $inviter, ?Server $server): array
    {
        static::where('user_id', $user->id)->whereNull('used_at')->delete();

        $secret = Str::random(64);
        $invite = static::create([
            'user_id' => $user->id,
            'token' => hash('sha256', $secret),
            'invited_by' => $inviter?->id,
            'server_id' => $server?->id,
            'expires_at' => now()->addHours(self::VALID_HOURS),
        ]);

        return [$invite, $secret];
    }

    public static function findValid(string $secret, string $email): ?self
    {
        $invite = static::with(['user', 'inviter', 'server'])
            ->where('token', hash('sha256', $secret))
            ->whereNull('used_at')
            ->where('expires_at', '>', now())
            ->first();

        if (!$invite || !$invite->user || strcasecmp($invite->user->email, $email) !== 0) {
            return null;
        }

        return $invite;
    }

    /** True when the user was invited but never finished setting up the account. */
    public static function pendingFor(User $user): bool
    {
        return static::where('user_id', $user->id)->whereNotNull('id')->exists()
            && !static::where('user_id', $user->id)->whereNotNull('used_at')->exists();
    }
}

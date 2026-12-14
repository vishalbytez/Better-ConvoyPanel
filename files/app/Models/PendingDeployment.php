<?php

namespace Convoy\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PendingDeployment extends Model
{
    protected $table = 'pending_deployments';

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected $casts = [
        'account_password' => 'encrypted',
        'should_create_server' => 'boolean',
        'start_on_completion' => 'boolean',
    ];

    public function server(): BelongsTo
    {
        return $this->belongsTo(Server::class);
    }

    public function template(): BelongsTo
    {
        return $this->belongsTo(Template::class);
    }
}

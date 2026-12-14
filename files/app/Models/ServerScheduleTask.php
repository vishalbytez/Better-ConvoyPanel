<?php

namespace Convoy\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ServerScheduleTask extends Model
{
    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected $casts = [
        'options' => 'array',
        'continue_on_failure' => 'boolean',
        'time_offset' => 'integer',
        'sequence_id' => 'integer',
    ];

    public function schedule(): BelongsTo
    {
        return $this->belongsTo(ServerSchedule::class, 'schedule_id');
    }
}

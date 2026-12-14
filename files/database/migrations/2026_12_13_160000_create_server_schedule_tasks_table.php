<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('server_schedule_tasks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('schedule_id')->constrained('server_schedules')->cascadeOnDelete();
            $table->unsignedInteger('sequence_id');
            $table->string('action', 20);                    // backup | start | restart | shutdown | stop
            $table->unsignedInteger('time_offset')->default(0); // seconds after the previous task
            $table->json('options')->nullable();
            $table->boolean('continue_on_failure')->default(false);
            $table->timestamps();
            $table->index(['schedule_id', 'sequence_id']);
        });

        Schema::table('server_schedules', function (Blueprint $table) {
            $table->boolean('only_when_online')->default(false)->after('timezone');
            $table->boolean('is_processing')->default(false)->after('is_active');
        });

        // Schedules are now Pterodactyl-style: cron + a list of tasks.
        DB::statement('ALTER TABLE server_schedules MODIFY action VARCHAR(20) NULL, MODIFY frequency VARCHAR(16) NULL, MODIFY timing JSON NULL');
    }

    public function down(): void
    {
        Schema::table('server_schedules', function (Blueprint $table) {
            $table->dropColumn(['only_when_online', 'is_processing']);
        });
        Schema::dropIfExists('server_schedule_tasks');
    }
};

<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('server_subusers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('server_id')->constrained('servers')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->json('permissions');
            $table->unsignedBigInteger('created_by')->nullable();
            $table->timestamps();
            $table->unique(['server_id', 'user_id']);
        });

        Schema::create('server_schedules', function (Blueprint $table) {
            $table->id();
            $table->foreignId('server_id')->constrained('servers')->cascadeOnDelete();
            $table->string('name', 64);
            $table->string('action', 20);               // backup | start | restart | shutdown | stop
            $table->string('frequency', 16);            // hourly | daily | weekly | monthly | custom
            $table->json('timing');                     // {minute, hour, day_of_week, day_of_month}
            $table->string('cron', 100);
            $table->string('timezone', 64)->default('UTC');
            $table->json('options')->nullable();        // backup: mode, compression, keep_last, delete_after_days
            $table->boolean('is_active')->default(true);
            $table->timestamp('next_run_at')->nullable()->index();
            $table->timestamp('last_run_at')->nullable();
            $table->string('last_status', 16)->nullable(); // success | failed | skipped
            $table->string('last_message', 500)->nullable();
            $table->unsignedBigInteger('created_by')->nullable();
            $table->timestamps();
        });

        Schema::table('audit_logs', function (Blueprint $table) {
            $table->unsignedBigInteger('server_id')->nullable()->after('user_id')->index();
        });

        Schema::table('backups', function (Blueprint $table) {
            $table->unsignedBigInteger('schedule_id')->nullable()->index();
        });
    }

    public function down(): void
    {
        Schema::table('backups', fn (Blueprint $t) => $t->dropColumn('schedule_id'));
        Schema::table('audit_logs', fn (Blueprint $t) => $t->dropColumn('server_id'));
        Schema::dropIfExists('server_schedules');
        Schema::dropIfExists('server_subusers');
    }
};

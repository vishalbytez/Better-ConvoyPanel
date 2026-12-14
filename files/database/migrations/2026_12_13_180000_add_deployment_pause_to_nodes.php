<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('nodes', function (Blueprint $table) {
            $table->boolean('deployment_paused')->default(false)->after('network');
        });

        Schema::create('pending_deployments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('server_id')->unique()->constrained('servers')->cascadeOnDelete();
            $table->string('type', 16)->default('build'); // build | rebuild
            $table->unsignedBigInteger('template_id')->nullable();
            $table->text('account_password')->nullable(); // encrypted cast
            $table->boolean('should_create_server')->default(true);
            $table->boolean('start_on_completion')->default(false);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pending_deployments');
        Schema::table('nodes', function (Blueprint $table) {
            $table->dropColumn('deployment_paused');
        });
    }
};

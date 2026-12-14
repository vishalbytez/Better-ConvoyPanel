<?php

use Convoy\Http\Controllers\Auth\InviteController;
use Illuminate\Support\Facades\Route;

// Subuser account setup (public, token protected, rate limited).
Route::get('/api/auth/invite/{token}', [InviteController::class, 'show'])->middleware('throttle:30,1')->where('token', '[A-Za-z0-9]{64}');
Route::post('/api/auth/invite/{token}', [InviteController::class, 'accept'])->middleware('throttle:10,1')->where('token', '[A-Za-z0-9]{64}');

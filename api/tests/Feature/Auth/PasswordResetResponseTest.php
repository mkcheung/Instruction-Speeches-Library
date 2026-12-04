<?php

use App\Http\Responses\Fortify\FailedPasswordStatusResponse;
use App\Http\Responses\Fortify\PasswordStatusResponse;
use App\Models\User;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Laravel\Fortify\Contracts\FailedPasswordResetLinkRequestResponse;
use Laravel\Fortify\Contracts\FailedPasswordResetResponse;
use Laravel\Fortify\Contracts\PasswordResetResponse;
use Laravel\Fortify\Contracts\SuccessfulPasswordResetLinkRequestResponse;

// Pins the Fortify password-response wiring: each shared response class
// serves both the forgot-password and reset-password contracts.

it('binds both success contracts and both failure contracts to the shared responses', function () {
    expect(app(SuccessfulPasswordResetLinkRequestResponse::class, ['status' => 'x']))->toBeInstanceOf(PasswordStatusResponse::class)
        ->and(app(PasswordResetResponse::class, ['status' => 'x']))->toBeInstanceOf(PasswordStatusResponse::class)
        ->and(app(FailedPasswordResetLinkRequestResponse::class, ['status' => 'x']))->toBeInstanceOf(FailedPasswordStatusResponse::class)
        ->and(app(FailedPasswordResetResponse::class, ['status' => 'x']))->toBeInstanceOf(FailedPasswordStatusResponse::class);
});

it('returns the reset-link-sent message for a known email', function () {
    Notification::fake();
    $user = User::factory()->create();

    $this->postJson('/forgot-password', ['email' => $user->email])
        ->assertOk()
        ->assertExactJson(['message' => trans(Password::RESET_LINK_SENT)]);
});

it('rejects a bad reset token with 422 and accepts a valid one with 200', function () {
    $user = User::factory()->create();
    $password = 'N3w-Passw0rd!xyz';

    $this->postJson('/reset-password', [
        'token' => 'bad', 'email' => $user->email,
        'password' => $password, 'password_confirmation' => $password,
    ])->assertStatus(422)->assertJsonPath('errors.email.0', trans(Password::INVALID_TOKEN));

    $this->postJson('/reset-password', [
        'token' => Password::broker()->createToken($user), 'email' => $user->email,
        'password' => $password, 'password_confirmation' => $password,
    ])->assertOk()->assertExactJson(['message' => trans(Password::PASSWORD_RESET)]);
});

<?php

namespace App\Http\Responses\Fortify;

use Illuminate\Http\JsonResponse;
use Laravel\Fortify\Contracts\PasswordResetResponse as PasswordResetResponseContract;
use Laravel\Fortify\Contracts\SuccessfulPasswordResetLinkRequestResponse as SuccessfulPasswordResetLinkRequestResponseContract;

/**
 * Success response for both password-broker flows — forgot-password (reset
 * link sent) and reset-password (password changed). Fortify resolves each
 * contract with `['status' => $status]`, the broker's translation key.
 */
class PasswordStatusResponse implements PasswordResetResponseContract, SuccessfulPasswordResetLinkRequestResponseContract
{
    public function __construct(protected string $status) {}

    public function toResponse($request): JsonResponse
    {
        // Sanctum's AuthenticateSession hashes the password into the
        // session (§5.9) — a reset here invalidates every other device's
        // session for free, nothing to do in this class for that.
        return new JsonResponse(['message' => trans($this->status)], 200);
    }
}

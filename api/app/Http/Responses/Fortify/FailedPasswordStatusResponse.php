<?php

namespace App\Http\Responses\Fortify;

use Illuminate\Validation\ValidationException;
use Laravel\Fortify\Contracts\FailedPasswordResetLinkRequestResponse as FailedPasswordResetLinkRequestResponseContract;
use Laravel\Fortify\Contracts\FailedPasswordResetResponse as FailedPasswordResetResponseContract;

/**
 * Failure response for both password-broker flows — forgot-password and
 * reset-password. Fortify resolves each contract with `['status' => $status]`,
 * the broker's translation key.
 */
class FailedPasswordStatusResponse implements FailedPasswordResetLinkRequestResponseContract, FailedPasswordResetResponseContract
{
    public function __construct(protected string $status) {}

    /**
     * @throws ValidationException
     */
    public function toResponse($request): never
    {
        // Keeps this on the standard {"message":..., "errors": {...}} 422
        // shape every other endpoint uses (STEP-01's 422 contract).
        throw ValidationException::withMessages([
            'email' => [trans($this->status)],
        ]);
    }
}

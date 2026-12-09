<?php

namespace App\Exceptions;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

/**
 * Shared base for domain exceptions whose whole HTTP contract is
 * `{"message": <the thrown message>}` with a fixed status. Laravel calls an
 * exception's own `render()` automatically, so subclasses need no entry in
 * bootstrap/app.php's `withExceptions()`. Subclasses stay distinct types —
 * callers catch them by class (e.g. UserResource's LastAdministratorException
 * handling) — and only declare their status.
 *
 * Exceptions with a fixed message, a `code` field, extra body keys or extra
 * headers (SpeechDeletedException, CaptionsDisabledException, the annotation
 * ones, ...) deliberately do not extend this.
 */
abstract class JsonMessageException extends RuntimeException
{
    abstract protected function status(): int;

    public function render(Request $request): JsonResponse
    {
        return new JsonResponse([
            'message' => $this->getMessage(),
        ], $this->status());
    }
}

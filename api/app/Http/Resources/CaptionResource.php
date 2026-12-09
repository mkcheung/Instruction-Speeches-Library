<?php

namespace App\Http\Resources;

use App\Models\SpeechAsset;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\Storage;

/**
 * The frozen STEP-09 backend contract §4: `{ captions: { vtt, status, ... } }`.
 * Wraps the speech's `captions` asset row, or `null` when none exists yet
 * (the honest empty state: `status: 'unavailable'`, every other field
 * null). The response combines TWO sources: the `speech_assets` row's own
 * `status`/`failure_code` and the VTT text itself, which lives in object
 * storage, not a column — so the VTT is read here only once the asset is
 * `ready`.
 *
 * @property SpeechAsset|null $resource
 */
class CaptionResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $asset = $this->resource;

        if ($asset === null) {
            return [
                'status' => 'unavailable', 'vtt' => null, 'failure_code' => null,
                'updated_at' => null, 'asset_id' => null, 'revision' => null,
            ];
        }

        return [
            'status' => $asset->status,
            'vtt' => $asset->status === 'ready'
                ? Storage::disk($asset->disk)->get($asset->path)
                : null,
            'failure_code' => $asset->failure_code,
            'updated_at' => $asset->updated_at,
            // §4's retry acceptance criterion ("failure is visible and
            // retryable") needs the asset id so the frontend can call the
            // existing POST /speeches/{speech}/assets/{asset}/retry route
            // (SpeechUploadController::retry, already generalized to
            // handle kind='captions') rather than just refetching a
            // permanently-failed row.
            'asset_id' => $asset->id,
            // STEP-09-VERIFICATION-PLAN.md §4.1 "Projection convergence
            // token": read-only, server-computed, `null` when unavailable
            // — never a client-supplied precondition or optimistic lock.
            'revision' => $asset->content_revision,
        ];
    }
}

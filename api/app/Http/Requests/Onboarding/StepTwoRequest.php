<?php

namespace App\Http\Requests\Onboarding;

use App\Support\ProfileRules;
use Illuminate\Foundation\Http\FormRequest;

class StepTwoRequest extends FormRequest
{
    /**
     * Both fields are individually skippable (§6.5) — `sometimes` +
     * `nullable` rather than `required`.
     *
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return ProfileRules::text();
    }
}

<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Drops schema nothing reads:
 *
 *  - `speech_assets.rendition`: never read; only E2E seeders wrote it.
 *  - `profiles.timezone` / `profiles.locale`: accepted by the profile update
 *    request but never returned, exported or read.
 *  - `reviews_reviewer_speech_index (reviewer_id, speech_id)`: redundant.
 *    Every reviewer-only lookup is served by the `reviewer_id` prefix of
 *    `reviews_reviewer_status_last_transition_index`, and every
 *    reviewer+speech lookup by `uq_reviews_speech_reviewer`.
 *
 * None of the columns is part of an index or CHECK constraint, so a plain
 * `dropColumn` works on both drivers (SQLite >= 3.35 native DROP COLUMN).
 * `down()` restores the original shapes, not the dropped values.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('DROP INDEX IF EXISTS reviews_reviewer_speech_index');

        Schema::table('speech_assets', function (Blueprint $table) {
            $table->dropColumn('rendition');
        });

        Schema::table('profiles', function (Blueprint $table) {
            $table->dropColumn(['timezone', 'locale']);
        });
    }

    public function down(): void
    {
        Schema::table('profiles', function (Blueprint $table) {
            $table->string('timezone', 64)->default('UTC');
            $table->string('locale', 10)->default('en');
        });

        Schema::table('speech_assets', function (Blueprint $table) {
            $table->string('rendition', 16)->nullable();
        });

        DB::statement('CREATE INDEX reviews_reviewer_speech_index ON reviews (reviewer_id, speech_id)');
    }
};

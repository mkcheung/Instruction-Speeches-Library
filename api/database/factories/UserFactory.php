<?php

namespace Database\Factories;

use App\Models\User;
use App\Support\Role;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

/**
 * @extends Factory<User>
 */
class UserFactory extends Factory
{
    /**
     * The current password being used by the factory.
     */
    protected static ?string $password;

    /**
     * Define the model's default state.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'name' => fake()->name(),
            // Explicitly null, not omitted: STEP-07 turned on
            // Model::preventAccessingMissingAttributes(), which
            // distinguishes "column exists and is NULL" from "this key was
            // never even set on the in-memory model" — a plain DB row has
            // the former for these three (nullable until onboarding step 1,
            // per the identity-columns migration's own comment), so a
            // factory-built instance must match that rather than omitting
            // the keys and only coincidentally working before this guard
            // existed.
            'first_name' => null,
            'last_name' => null,
            'username' => null,
            'email' => fake()->unique()->safeEmail(),
            'email_verified_at' => now(),
            'password' => static::$password ??= Hash::make('password'),
            'remember_token' => Str::random(10),
            // §7.8: UserResource now reads these three QuotaService columns
            // on every /api/me response. Same preventAccessingMissingAttributes
            // reasoning as first_name/last_name/username above — a plain DB
            // row always has these three (migration defaults), so a
            // factory-built instance must match that explicitly rather than
            // omitting the keys and relying on a model reload that never
            // happens between create() and an in-memory resource read.
            'storage_bytes_used' => 0,
            'quota_bytes' => 5 * 1024 * 1024 * 1024,
            'uploads_in_flight' => 0,
        ];
    }

    /**
     * Indicate that the model's email address should be unverified.
     */
    public function unverified(): static
    {
        return $this->state(fn (array $attributes) => [
            'email_verified_at' => null,
        ]);
    }

    public function member(): static
    {
        return $this->withRole(Role::MEMBER);
    }

    public function coach(): static
    {
        return $this->withRole(Role::COACH);
    }

    public function admin(): static
    {
        return $this->withRole(Role::ADMIN);
    }

    public function superAdmin(): static
    {
        return $this->withRole(Role::SUPER_ADMIN);
    }

    /**
     * Assigns the role right after the row is written, exactly as a
     * `create()` followed by `assignRole()` would. The roles themselves come
     * from the `create_default_roles` migration.
     */
    private function withRole(string $role): static
    {
        return $this->afterCreating(fn (User $user) => $user->assignRole($role));
    }
}

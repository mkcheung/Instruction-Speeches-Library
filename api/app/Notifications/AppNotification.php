<?php

namespace App\Notifications;

use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Notification;

/**
 * Shared shape of every app notification: queued, delivered by mail and
 * as an in-app `database` row, with `toArray()` mirroring `toDatabase()`.
 * Subclasses own their `toMail()`/`toDatabase()` content; the
 * `toDatabase()` payload is the contract the frontend `NotificationType`
 * union reads, so keep its keys stable.
 */
abstract class AppNotification extends Notification implements ShouldQueue
{
    use Queueable;

    /**
     * @return array<int, string>
     */
    public function via(object $notifiable): array
    {
        return ['mail', 'database'];
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(object $notifiable): array
    {
        return $this->toDatabase($notifiable);
    }

    /**
     * @return array<string, mixed>
     */
    abstract public function toDatabase(object $notifiable): array;

    /**
     * The reviewer's full name, or null when there is no reviewer.
     *
     * `reviews.reviewer_id` is nullable with `ON DELETE SET NULL`, so the
     * reviewer is null only if the user row is hard-deleted (`ShouldQueue`
     * gives that a window to land in before a queued notification renders).
     * Account erasure (AccountErasureService) keeps the row and nulls
     * first/last name, so an erased reviewer yields `''`, not null — the
     * callers' fallbacks below do not catch that case.
     * Callers pick their own fallback: mail uses `?? 'A reviewer'`, the
     * database payload keeps `actor_name` null.
     */
    protected function reviewerName(?User $reviewer): ?string
    {
        return $reviewer !== null ? trim("{$reviewer->first_name} {$reviewer->last_name}") : null;
    }
}

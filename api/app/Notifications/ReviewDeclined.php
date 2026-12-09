<?php

namespace App\Notifications;

use App\Models\Review;
use App\Support\FrontendUrl;
use Illuminate\Notifications\Messages\MailMessage;

/**
 * MODERNIZATION_PLAN §7.5 — dispatched by App\Services\ReviewService::decline
 * to the speech owner.
 *
 * The action link uses `FrontendUrl::to()` (App\Support\FrontendUrl), not
 * the bare `url()` helper, which resolves against the API's own origin —
 * see that class's docblock. It also uses `$speech->id`, not
 * `$speech->ulid`: the SPA route (`web/src/App.tsx`'s
 * `path="/speeches/:id"`, read as `Number(id)`) expects the numeric
 * database id.
 */
class ReviewDeclined extends AppNotification
{
    public function __construct(private readonly Review $review) {}

    public function toMail(object $notifiable): MailMessage
    {
        $speech = $this->review->speech;
        $title = $speech->title ?? 'a speech that has since been removed';
        // Erased reviewer: see AppNotification::reviewerName().
        $reviewerName = $this->reviewerName($this->review->reviewer) ?? 'A reviewer';

        $message = (new MailMessage)
            ->subject("{$reviewerName} declined your review invitation")
            ->line("{$reviewerName} declined your invitation to review \"{$title}\".");

        return $speech === null ? $message : $message->action('Invite someone else', FrontendUrl::to("/speeches/{$speech->id}"));
    }

    /**
     * @return array<string, mixed>
     */
    public function toDatabase(object $notifiable): array
    {
        $speech = $this->review->speech;

        return [
            'type' => 'review.declined',
            'review_id' => $this->review->id,
            'speech_id' => $this->review->speech_id,
            'speech_title' => $speech?->title,
            'actor_name' => $this->reviewerName($this->review->reviewer),
            'url' => $speech === null ? null : FrontendUrl::to("/speeches/{$speech->id}"),
        ];
    }
}

<?php

namespace App\Services;

use App\Models\AuditLog;
use App\Models\CoachApplication;
use App\Models\User;
use App\Notifications\CoachApplicationApproved;
use App\Notifications\CoachApplicationRejected;
use App\Support\AuditAction;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

/**
 * STEP-12-FROZEN-CONTRACT.md §3: the ONE place a coach application is
 * approved or rejected (and, since Tier 2 #29, claimed for review) — used by both the (future) admin API surface and
 * every Filament action, so "coach approval routes through
 * RoleAssignmentService::assign(), never a direct assignRole()" holds no
 * matter which UI triggers it.
 *
 * PLAN-CODE-REVIEW-FOLLOW-UP.md §8.2 (R5). Lock order: `admin_roster` ->
 * fresh applicant user -> addressed application -> role/audit writes. The
 * passed models are only addresses (IDs); every decision is made on the
 * freshly locked rows, so a stale snapshot cannot authorize a second terminal
 * transition. One terminal winner: repeating the winning decision is a no-op
 * (first reason/time kept, no new role/audit/notice); the opposite decision,
 * a draft or a withdrawn application is a controlled 409. Approval is also a
 * 409 without a clean document, or once the applicant's erasure has started
 * (PLAN-COACH-APPLICATION-REVIEW-PAGE.md §7, §9).
 *
 * `role.assign` is re-authorized here against the freshly read actor and the
 * locked applicant (callers' earlier Gate check may be stale after the roster
 * lock wait). Winner notifications are registered with DB::afterCommit so a
 * rollback, at any nesting depth, sends none; a delivery failure is logged
 * with the committed decision's identity and never reruns decision effects.
 * SQLite cannot demonstrate row/advisory lock behavior.
 */
class CoachApplicationDecisionService
{
    public function __construct(private readonly RoleAssignmentService $roles) {}

    public function approve(User $admin, CoachApplication $application, ?string $reason = null): void
    {
        $this->decide('approved', $admin, $application, $reason);
    }

    public function reject(User $admin, CoachApplication $application, ?string $reason = null): void
    {
        $this->decide('rejected', $admin, $application, $reason);
    }

    private function decide(string $outcome, User $admin, CoachApplication $application, ?string $reason): void
    {
        DB::transaction(function () use ($outcome, $admin, $application, $reason): void {
            [$actor, $applicant, $locked] = $this->lockAndAuthorize($admin, $application);

            if ($locked->status === $outcome) {
                return;
            }

            abort_unless(
                in_array($locked->status, CoachApplication::UNDECIDED_STATUSES, true),
                Response::HTTP_CONFLICT,
                "CoachApplication#{$locked->id}: cannot be {$outcome} from status \"{$locked->status}\".",
            );

            // PLAN-COACH-APPLICATION-REVIEW-PAGE.md §7 (Q3): approval needs at
            // least one clean document. Read on the locked row; addDocuments
            // locks the same row, so an upload cannot race this check.
            abort_if(
                $outcome === 'approved' && ! $locked->hasDownloadableDocument(),
                Response::HTTP_CONFLICT,
                "CoachApplication#{$locked->id}: cannot be approved without at least one clean document.",
            );

            // §9: erasure stamps `erasure_started_at` under this same user
            // lock before step 1, so an approval cannot land between the
            // stamp and step 6c and leave an anonymized account holding the
            // coach role. Reject stays open: it grants nothing.
            abort_if(
                $outcome === 'approved' && $applicant->erasure_started_at !== null,
                Response::HTTP_CONFLICT,
                'The applicant is erasing their account.',
            );

            if ($outcome === 'approved') {
                $locked->approve($actor, $reason);
                $this->roles->assign($actor, $applicant, 'coach');
            } else {
                $locked->reject($actor, $reason);
            }

            AuditLog::record(
                action: $outcome === 'approved' ? AuditAction::COACH_APPLICATION_APPROVED : AuditAction::COACH_APPLICATION_REJECTED,
                actorId: $actor->id,
                subjectType: CoachApplication::class,
                subjectId: $locked->id,
                metadata: ['applicant_id' => $locked->user_id, 'reason' => $reason],
            );

            $applicationId = $locked->id;
            $applicantId = $applicant->id;
            $actorId = $actor->id;

            DB::afterCommit(function () use ($outcome, $applicationId, $applicantId, $actorId, $reason): void {
                try {
                    $notice = $outcome === 'approved'
                        ? new CoachApplicationApproved($applicationId, $reason)
                        : new CoachApplicationRejected($applicationId, $reason);
                    User::query()->findOrFail($applicantId)->notify($notice);
                } catch (Throwable $e) {
                    Log::error('CoachApplicationDecisionService: decision committed but its notification failed; replay only the notice.', [
                        'application_id' => $applicationId,
                        'outcome' => $outcome,
                        'applicant_id' => $applicantId,
                        'actor_id' => $actorId,
                        'exception' => $e->getMessage(),
                    ]);
                }
            });
        });

        $this->syncCallerModel($application);
    }

    /**
     * Tier 2 #29 (PLAN-COACH-APPLICATION-REVIEW-PAGE.md §14): the explicit
     * admin "Start review" claim, `submitted -> under_review`. Same lock
     * order and fresh-actor `role.assign` re-check as `decide()`, so a stale
     * page cannot overwrite an `approved`/`rejected`/`withdrawn` row with
     * `under_review` (the model's `beginReview()` alone would save the
     * caller's in-memory snapshot). Repeating it is a no-op; any other
     * status is a 409. Audited; deliberately no applicant notification.
     */
    public function beginReview(User $admin, CoachApplication $application): void
    {
        DB::transaction(function () use ($admin, $application): void {
            [$actor, , $locked] = $this->lockAndAuthorize($admin, $application);

            if ($locked->status === 'under_review') {
                return;
            }

            abort_unless(
                $locked->status === 'submitted',
                Response::HTTP_CONFLICT,
                "CoachApplication#{$locked->id}: cannot start review from status \"{$locked->status}\".",
            );

            $locked->beginReview();

            AuditLog::record(
                action: AuditAction::COACH_APPLICATION_REVIEW_STARTED,
                actorId: $actor->id,
                subjectType: CoachApplication::class,
                subjectId: $locked->id,
                metadata: ['applicant_id' => $locked->user_id],
            );
        });

        $this->syncCallerModel($application);
    }

    /**
     * The shared preamble, inside the caller's transaction: `admin_roster`
     * -> fresh actor (roles read after the roster wait, no actor-row lock)
     * -> locked applicant -> locked application, then `role.assign`
     * re-authorized on those fresh rows.
     *
     * @return array{User, User, CoachApplication} actor, applicant, locked application
     */
    private function lockAndAuthorize(User $admin, CoachApplication $application): array
    {
        $this->roles->acquireAdminRosterLock();

        $actor = User::query()->findOrFail($admin->id);
        $applicant = User::query()->whereKey($application->user_id)->lockForUpdate()->firstOrFail();
        $locked = CoachApplication::query()->whereKey($application->id)->lockForUpdate()->firstOrFail();

        Gate::forUser($actor)->authorize('role.assign', $applicant);

        return [$actor, $applicant, $locked];
    }

    /** Keep a caller-held model in step with the committed row. */
    private function syncCallerModel(CoachApplication $application): void
    {
        $application->setRawAttributes(
            CoachApplication::query()->whereKey($application->id)->firstOrFail()->getAttributes(),
            true,
        );
    }
}

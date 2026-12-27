# Shared coaching decisions for TrainGPT

**Status:** design and offline prototype. No schema migration, live routing, model change or plan write in this branch. [Policy code](../utils/coachingPolicy.ts) implements decision precedence, evidence selection and review routing. [Framework](coaching-framework.md) describes the intended experience.

## Current seams

- The mobile consultation and manual setup collect different facts. The voice tool and draft decoder constrain race types. Free text can carry a restriction or benchmark without populating the field consumed by the planner.
- Settings uses training_defaults, results use fitness_tests_v1, and plans preserve their own params. A spoken number can become a note. The distinction between heart rate and pace is material.
- The scaffold, strategy, enrichment, calendar guidance and weekly adaptation can express different targets. A cached workout can outlive a corrected benchmark.
- Existing plan validation checks structural quality. The [audit](coaching-evaluation.md) highlights coaching questions that require comparison across athletes.

## Proposed data flow

1. **Observe.** Device imports, settings, race results, completed sessions, voice and forms submit observations. An observation includes athlete, source, discipline, metric, raw unit, normalized value, interval, context, observed time, recorded time, permission scope and superseded record. Retain only consented data. Avoid raw audio storage.
2. **Reconcile.** Deduplicate by provider identity and time window. Keep manual corrections separate from imports. Resolve ambiguity with the athlete. Never turn a note into confirmed medical clearance, an FTP measurement or a binding schedule change. Explicitly review extracted restrictions. Missing review blocks publication.
3. **Assess.** Produce an immutable, versioned snapshot per athlete and purpose. Include event, local date and timezone, constraints, protected work, source coverage, per-sport skill, exposure, available equipment, current measurements, historical bests, subjective response and unresolved questions. Carry evidence references and confidence per metric. A history opt-out excludes imported aggregates and derivatives from that consultation.
4. **Decide.** A pure policy returns a next action, reason, known facts, unresolved inputs, allowed actions and proposed strategy. Priority is pause or safety hold, factual ambiguity, feasibility, strategy review, then planning. A hold may still explain the reason and offer safe planning help. An LLM can phrase the explanation, extract candidate facts and propose bounded alternatives.
5. **Compile.** Determine feasible sessions, durations and progression from the reviewed strategy. Each target carries sport, zone, units, method, evidence version and validity. Store structured warm-up, work, recovery and cooldown. Sum durations and validate targets, spacing, constraints, missed-work rules and race proximity after every edit. Reject inconsistent output. Render from the validated structure in both clients.
6. **Confirm.** Provide the actual draft, evidence and editable assumptions. Confirm server-side against athlete identity, snapshot version, schedule version and draft ID. Use an idempotency key and atomic replacement. A stale draft returns a conflict plus the changes to review. Never let the model execute a mutation.
7. **Learn.** Match completion by session identity or an explicit reviewed match. Record effort, deviations, conditions, reason and uncertainty. Generate a proposed future-only diff. Preserve completed, skipped, paused, locked and race sessions. Attach a decision record before changing the calendar.

## Proposed service boundaries

| Consumer | Reads | Returns | Reject or recover |
| --- | --- | --- | --- |
| Voice, web and native intake | Consented snapshot and last confirmed turn | Candidate fact changes, one next action and permitted questions | Preserve the last valid turn on timeout. Manual intake uses the same draft. |
| Assessment | Validated observations and local assessment date | Snapshot version, conflict list and evidence per discipline | Keep unknown values unknown. Union active restrictions until resolved. |
| Planning | Reviewed snapshot and policy version | Draft ID, validated sessions, rationale and unresolved assumptions | Return an explicit conflict if no safe schedule fits. |
| Workout view and Pip | Same session revision and evidence references | Identical targets and explanations in preferred units | Suppress obsolete generated prose until refreshed. |
| Weekly adaptation | Snapshot, calendar revision and matched execution | Per-session before and after values, reasons and remaining risks | Abort on concurrent changes or incomplete evidence. |
| Feedback and audit | Redacted decision IDs and outcome categories | Rates by cohort, coverage, overrides and regressions | No raw personal notes, tokens or audio in logs. |

Persist snapshots and revisions behind athlete-scoped access controls. Derive identity from authenticated context. Validate all model and client fields at runtime. Keep user-editable metadata out of authorization. On disconnect or deletion invalidate affected derived data and cached context according to consent and retention rules. Keep optional legacy fields readable during migration. Scope reminders and calendar refreshes to a successful commit.

## Prototype boundary

The prototype receives reviewed labels. It does not infer restrictions, validate a treatment decision, compute a finish time or generate a calendar. Its opening reference is the sum of per-sport medians for four complete weeks, capped at availability. It is a comparison value, never a prescribed dose. Zero and missing are distinct. Variation, partial weeks and technique limitations need explicit handling before production. A recent comparable reference can be shown as context only. An athlete-confirmed baseline without Strava still needs a separate source path. A test candidate needs scheduling and readiness checks before it can become a workout.

## Delivery order

1. **Protect restrictions.** Make an unresolved restriction unpublishable across all entry points. Add explicit read-back, correction and a hold state. Test lost turns, edits, retries and pre-existing drafts. Existing drafts remain read-only on conflict.
2. **Unify inputs.** One typed intake adapter for runners and triathletes, independent discipline history, source permission, dates and units. Reconcile settings and benchmark results with confirmation. Test the entire path from spoken or typed values to workout targets.
3. **Compare before prescribing.** Run policy in shadow against representative synthetic cases and reviewed, consented samples. Inspect differences in opening load, targets and hard minutes by discipline. Resolve false holds and unexplained jumps. Approve a conservative first-week policy with a qualified coach.
4. **Connect planning and explanations.** Store one structured prescription and its reasons. Verify parity across web, iOS, voice and exports. Revalidate enrichment and downgrades. Test offline recovery and rejected drafts.
5. **Close the loop.** Add structured effort feedback, schedule disruption and uncertainty. Evaluate longitudinal simulations before enabling any upward adjustment.
6. **Release gradually.** Use independent server switches for reads, drafts and writes. Compare hold rates, dropped constraints, invented target rates and corrections by cohort. Block release on a critical failure. Disable new writes first on rollback, keep existing calendars readable and never replay pending changes automatically.

## Decisions needed before rollout

A coach should review how to convert baseline observations into initial workload and which return-to-training signals permit progress. Product and privacy review should cover consent for voice use, edited history and retention. Test a disconnected device, interrupted consultation, stale plan, unit change, declined permission and manual correction on real clients. No app release is implied by this document.

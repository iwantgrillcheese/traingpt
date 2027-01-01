# Architecture map

This is a verified navigation map of the inspected checkout on `v3/training-engine`,
not a production deployment inventory or a full architecture audit.

## Existing stack and boundaries

| Area | Repository evidence | Notes |
| --- | --- | --- |
| Web | `package.json`, `app/`, `components/` | Next.js 15.5.9 dependency range, React 19.2.3, TypeScript, Tailwind 3 |
| Native | `mobile/package.json`, `mobile/src/` | Expo 54, React Native 0.81.5, React 19.1, React Navigation 7; iOS and Android scripts |
| Data/auth | `lib/supabase/server`, `supabase/migrations/`, Supabase packages | Supabase/Postgres and authenticated server routes; applied production migrations unverified |
| Plan generation | `app/api/finalize-plan/route.ts`, `utils/buildRunningScaffold.ts`, `utils/buildTriathlonScaffold.ts` | Deterministic scaffolds and orchestration |
| Strategy/assessment | `utils/coachV2.ts`, `utils/coachStrategy.ts`, `utils/planAssessment.ts`, `utils/requestCoachStrategy.ts` | Inspect the actual route for ordering and model boundaries |
| Validation/constraints | `utils/validateGeneratedPlan.ts`, `utils/repairGeneratedPlan.ts`, `utils/scheduleAthleteContext.ts`, `utils/enforceTriathlonTimeBudget.ts` | Validate delivered output, not only scaffold intent |
| Targets/history | `utils/sessionTargets.ts`, `utils/calibration.ts`, `utils/sessionCompletion.ts`, `utils/mergeSessionWithStrava.ts` | Preserve units, provenance and stable session identity |
| Adaptation/pause | `utils/adaptNextWeek.ts`, `utils/trainingPause.ts` | Future adjustments must preserve prior history |
| SEO | `scripts/seo/`, `.github/workflows/seo-*.yml`, `next-sitemap` dependency | Existing automation exists; this team setup creates none |
| Analytics/infrastructure | `docs/posthog-v1.md`, `.github/workflows/`, AGENTS.md | PostHog, GitHub and Vercel; production access/settings not inspected |

Versions above are manifest declarations, not a fresh dependency-install audit.
The finalize route imports `mobile/src/utils/planReview`, `athleteEvidence` and
`fitness`: web/server and mobile are not independent code silos. Review shared
consumers when changing training behavior.

## Architectural contract

Athlete inputs → structured athlete state → deterministic scheduling → validated
plan → AI enrichment/explanation. Preserve existing auth, Strava scope,
constraints, session identity and legacy data. Distinguish nominal scaffold
anchors, validation floors and final saved durations/targets.

[Coaching architecture](coaching-architecture.md) contains a proposed
observe/reconcile/assess/decide/compile/confirm/learn pipeline. Its snapshot,
revision and policy service boundaries are proposals unless verified in code.
The historical [evaluation](coaching-evaluation.md) measures specific offline
paths and explicitly bypasses live model calls, database writes and UI.

## Inspection limits

Production topology, deployed commit, active feature flags, actual schema state,
provider contracts and credentials were not inspected. `mobile/README.md` calls
itself a foundation; its old priority list is not a verified current roadmap.
PR #170 and its base PR chain contain ongoing work; ownership and coordination records
are maintained in the private operations repository.

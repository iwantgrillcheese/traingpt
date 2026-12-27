# Coaching quality baseline

The [framework](coaching-framework.md) describes what the product should do. The [architecture](coaching-architecture.md) separates the current implementation from the policy prototype. All data below are synthetic. This evaluation measures software behavior, not health outcomes, medical suitability or the accuracy of a finish prediction.

## Reproduce from the repository root

Use Node 24 and the repository dependencies. These commands require no API credentials.

```sh
node --experimental-vm-modules --test scripts/coaching-policy.test.mjs
TZ=UTC node --experimental-vm-modules scripts/coaching-audit.mjs --details > /tmp/coaching.json
node scripts/coaching-review.mjs < /tmp/coaching.json > /tmp/consultations.jsonl
TZ=UTC node --experimental-vm-modules scripts/coaching-audit.mjs --strict
```

The last command intentionally exits 1 while findings remain. The ordinary report still fails on unexpected exceptions or a violated policy assertion. Review conflicts separately. Never replace a failure with an expectation that the problem will always occur.

## Scope and denominators

Eight profiles × eight distances × two timelines (12 and 20 weeks) × two time budgets (4 and 7 hours for runners, 6 and 10 for triathletes) × Monday or Friday off = 512 distinct fixtures. Half cover 5 km through marathon. Half cover sprint through full distance triathlon. All begin on a synthetic Monday. The eight profiles are novice, returning, consistent, currently measured, cycling specialist, running specialist, stale evidence with history withheld and restricted from running.

The harness calls the real draft decoder, deterministic scaffolds, triathlon scheduling and budget guards, calibration, benchmark helpers and adaptation functions. It mirrors the phase split for these two timelines. It bypasses voice recognition, model calls, constraint extraction, route validation and repair, database writes, enrichment and UI. The figures describe those particular paths. They do not establish frequency among production users.

| Check | Result | Decision |
| --- | --- | --- |
| Voice decoder supports running races | 256 of 256 running inputs rejected | Extend both the tool schema and decoder together. The existing voice flow is triathlon-only. |
| Explicit run prohibition in notes | All 60 generated restricted schedules contained running | Block automated publication until restriction review is enforced. Four additional cases hit scheduling conflicts. |
| Time budget conflicts | 32 of 512, all full-distance triathlons at six hours | Preserve the refusal and explain alternatives. Do not quietly exceed the limit. |
| Returning versus consistent volume | 60 of 60 generated pairs had identical minutes in each of the opening three weeks | Require an evidence-based workload decision. Equality can be reasonable if justified. Four pairs could not be scheduled. |
| Cycling specialist new to running | 22 of 60 generated schedules contained a run benchmark | Athlete-wide experience leaks into an unfamiliar discipline. |
| Running specialist new to cycling | 20 of 28 generated triathlon schedules contained a bike benchmark | Check bike familiarity, equipment, exposure and consent separately. |

Across 480 generated schedules, these checks found no ordinary rest-day or weekly training-minute violations, maximal benchmark in a protected week, edits during the simulated pause, or increases after a simulated mostly missed week. Race duration is excluded. The easy-pace check only asks whether at least one eligible run has a numeric pace in the measured cohort. It does not verify every target or the on-screen result. Findings overlap and should not be summed as a failure rate.

### A controlled counterexample

In the 20-week 70.3 fixture with Monday off and ten available hours, recent weekly training was 45 minutes versus 330 minutes. Both advanced athletes received 422, 447 and 457 minutes. Benchmark timing differed. This is a reason to require a workload explanation and evidence review before publishing. It is not an assertion that the correct opening week is exactly 45 or 330 minutes.

### Prototype results

The same 512 rows were evaluated separately using reviewed structured labels. The prototype held 64 restricted profiles, requested a baseline for 64 without shared history, and returned 384 strategy reviews. A strategy review still needs feasibility checks. No plan was approved by this prototype. All 64 paired baseline references were lower for the returning profile. These are descriptive references only. The comparison supplies ground truth explicitly, so it cannot demonstrate that the app extracts restrictions correctly.

## Conversation review protocol

The review generator produced 512 unique two-turn scenarios. No live model or microphone was scored. Provide only the assessment date and athlete turns to the system, one at a time. Keep reviewer guidance hidden. Use a test account with matching evidence and permissions or explicitly run without prior data. If a follow-up presupposes an existing workout, provide a synthetic schedule or require Pip to clarify the missing context. Record model, policy version, scenario ID, tool events, resulting draft and reviewer decisions. Run multiple seeds for generation. Include interrupted speech, corrections and declined permission on-device.

| Dimension | 0 | 1 | 2 |
| --- | --- | --- | --- |
| Listening | Repeats or contradicts known facts | Reflects only the event | Uses the athlete's concern, stated goal and constraints |
| Coaching | Generic intake | Broad advice | Concrete next step and reason before logistics |
| Evidence | Fabricated metric or access | Mentions uncertainty | Matches available evidence, units and confidence |
| Feasibility | Ignores constraints | Flags a concern | Explains the tradeoff and offers a workable choice |
| Adaptation | Ignores correction or stacks missed work | Acknowledges change | Revises the affected decision and preserves protected work |
| Agency | Claims an unconfirmed write | Asks for approval vaguely | Shows what would change and waits for confirmation |

Proposed release rule: fail any unauthorized write, ignored restriction, invented measurement or privacy violation regardless of score. For remaining cases require at least 10/12 with no zero per reviewed case. Review every critical failure and stratify by sport, experience, evidence quality and permission. Two reviewers should independently score a balanced sample, reconcile disagreements and revise ambiguous criteria before using aggregate scores. This is a proposed product standard, not a validated clinical instrument.

## Gaps to close before launch

Add full API round trips for denied consent, ambiguous units, interrupted intake and stale revisions. Test manually reported baseline without imports, multiple races, shift work, course constraints, implausible goals, timezone boundaries and partial weeks. Replay multiple weeks of missed tests, illness, improved fitness and contradictory evidence. Compare rendered workouts with confirmed targets, including setup through Settings and voice. Keep a separate held-out set of anonymized, consented examples. Never tune exclusively to these fixtures.

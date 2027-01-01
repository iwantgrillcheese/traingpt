# Product vision — TrainGPT

## Established direction

Brand source: founder decision ORG-007 (2026-12-31, recorded in the private
operations decision log). Brick is a historical name only. Product principles:
[AGENTS.md](../AGENTS.md); its older branding is awaiting administrative correction.
TrainGPT is an adaptive endurance training platform for runners
and triathletes. Both groups are first-class users. Existing athletes, calendars
and history must be preserved.

> The athlete tells TrainGPT what changed. TrainGPT understands what that means for
> their training.

Priorities are trustworthy plans, simple athlete UX, useful adaptation,
explainability, retention through coaching value and eventual scale to 100k+
athletes. That scale is a goal, not a verified current user count.

The primary schedule surface is the month calendar. Preserve the premium,
understated endurance identity and improve existing screens rather than routinely
replacing them. No product rename, domain migration or identifier change is planned.

## Product boundaries

- Deterministic code owns schedule structure and constraints.
- AI interprets supported input and explains validated decisions.
- A secondary event modifies one coherent plan; unlimited independent goals are
  not authorized.
- Completion, pauses, moved workouts and missing uploads are different states.
- Observed training behavior is not proof of physiological superiority.
- Athlete agency and truthful explanations take precedence over impressive claims.

## Proposed experience versus delivered behavior

[Coaching framework](coaching-framework.md) describes a proposed product standard.
[Coaching architecture](coaching-architecture.md) explicitly includes design and
offline prototype work. Neither is proof that every proposed capability ships.
Use [architecture](architecture.md) and inspect the current route/client before
claiming a feature is implemented.

## Unknowns requiring founder input

Current production release/commit, current user count, approved near-term
roadmap, pricing strategy, acquisition targets and coaching outcome benchmarks
were not established by this organizational setup. Do not invent them.

# Training philosophy

## Existing engineering/product commitments

Source: [AGENTS.md](../AGENTS.md).

- Support runners and triathletes with one coherent, event-anchored plan.
- Respect availability, rest, sport-specific access and weekly-hour ceilings.
  Surface infeasible constraints rather than silently violating them.
- Build sensible Base → Build → Peak → Taper progression, with deloads and
  meaningful anchors. A final limiter is a safety rail, not the main planner.
- Separate recent training, lifetime history, experience, current measurements
  and available hours. Availability alone is not demonstrated tolerance.
- Prefer stable session identity for completion. Moved/early sessions, pauses,
  travel and missing uploads are not interchangeable with non-adherence.
- Preserve history. Do not claim medical clearance or invent medical rules from
  ambiguous free text.
- AI may explain and interpret supported fields; deterministic code owns dates,
  load, scheduling and guardrails.

## Evidence and hypotheses

[Coaching methodology](coaching-methodology.md) already contains cited evidence
on sport-specific benchmarks, intensity distribution, specificity, taper and
subjective monitoring. Reuse and verify those sources before repeating research.
Its exact test timing, duration progressions and reassessment intervals are
product/coaching heuristics, not universal scientific facts.

[Coaching framework](coaching-framework.md) is a proposed experience standard.
[Coaching evaluation](coaching-evaluation.md) reports synthetic software behavior,
not health outcomes or production prevalence. Historical findings need
reproduction against the assigned revision before being presented as current.

Research deliverables must distinguish established evidence, population-specific
findings, commercial guidance, hypotheses and unknowns. Include source/date,
applicability, limitations and a proposed test. Do not automatically turn a
reviewer's suggested dose or PR comment into an approved coaching policy.

## Evaluation contract

Use fixed-date synthetic athletes across sports, experience, recent exposure,
budgets, timelines, units and constraints. Compare opening load, weekly
progression, peak anchors, taper and actual saved targets. Trace any mismatch
through the real caller; isolated helper behavior may not be reachable end-to-end.
Qualified coaching review and athlete-outcome validation remain separate from
passing software tests.

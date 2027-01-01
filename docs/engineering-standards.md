# Engineering standards

Read [AGENTS.md](../AGENTS.md) first; this document indexes its existing rules.

## Implementation

- Inspect current code, callers, mobile consumers and existing helpers first.
- Prefer small typed changes and deterministic pure functions. Avoid duplicate
  business logic, unrelated refactors and dependencies without a clear need.
- Preserve historical plans/completions, ownership checks and Strava behavior.
- Use backward-compatible Supabase migrations; tolerate legacy null/missing
  fields. Never apply migrations to production without founder approval.
- Validate model/client input server-side. Keep secrets and raw athlete notes
  out of prompts, logs, analytics and GitHub.
- Work in an assigned isolated worktree for concurrent implementation.

## Validation

Substantive changes require independent QA and read-only code review against the
same revision. Authors cannot self-certify independent validation. Reviewers
report defects; implementers own repairs.

Available root package scripts include `typecheck`, `lint`, `test:plans`,
`test:calendar`, `test:strava`, `test:threshold`, `test:athlete-context`,
`test:duration`, `test:feedback`, `test:email`, `plan:quality`, `build` and `verify`.
`mobile/package.json` has `typecheck`. Inspect each script before running it;
existence is not proof it works in the current environment.

`verify` chains checks through Yarn. `test:athlete-context:live` is explicitly
live; do not treat it as an offline test. `seo:daily` imports OpenAI and writes
content files. Do not run live tests, generators, publishing workflows or
production-connected scripts as routine validation.

For training changes, use deterministic synthetic scenarios covering race type,
budget, experience, duration, constraints, secondary goals and completion/pause
semantics. Report per-week phase, deload, sessions, minutes, longest run/ride,
key-work durations and post-processing changes. Inspect actual delivered output.

Run checks appropriate to the change. Organization-only edits need config
discovery, model/permission checks, link/scope checks and diff validation; an app
build does not validate agent permissions. Never claim a check passed if not run.

## Handoff format

Include issue/PR, exact revision/worktree, scope, changes, evidence, commands and
results, migrations, blockers, known limitations, manual checklist and next
recommendation. Mark unverified predictions. Stop after completion.
Deployment, merge, publication, production data changes and new paid services
require explicit founder approval.

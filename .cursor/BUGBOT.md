# TrainGPT generator review

For changes to training plans, follow AGENTS.md. Codex owns implementation and regression tests. Grok Build reviews independently in the GitHub pull request. Keep edits on the author's side. The owner decides on merging and release.

## What to check

- Trace a synthetic athlete from input through final scheduled sessions. Check pace units (mi/km), threshold source, FTP and CSS. Distinguish stale data, missing data and confirmed inactivity.
- Compare an experienced athlete returning after a break with a beginner and a consistently training athlete. Inspect opening load, progression, recovery weeks and peak sessions separately. Distinguish nominal targets, validation floors and actual output.
- Try one constrained week. Check rest days, available disciplines, weekly cap, long sessions, brick pairing and benchmark spacing. Identify the first step where a valid plan becomes invalid or a target changes silently.
- Check that Pip's description matches what is saved. Look for changes to production behavior, exposure of athlete data and accidental writes in comparison runs.

## Feedback

For each concrete defect, give severity, file and line, a minimal synthetic input, expected and observed behavior, and a regression test suggestion. State what you actually ran and mark predictions as unverified. Avoid duplicate comments and style-only changes. For a disputed result, propose a test that would distinguish the explanations. Never include real activity records or credentials.

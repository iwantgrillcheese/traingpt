# TrainGPT voice coach

## Release sequence

1. Apply supabase/migrations/20261226211500_coach_change.sql after the existing move_training_session migration in a staging database. The new RPC uses the authenticated user's permissions and needs no service key.
2. Deploy the branch's app/api routes to staging. Set OPENAI_API_KEY on the server only. VOICE_COACH_MODEL defaults to gpt-realtime. VOICE_COACH_ENABLED=false blocks new calls. Confirm Realtime access and set provider spend alerts before inviting testers. Six starts per hour per user per server process is a local throttle. Use a shared quota before scaling beyond a small test.
3. Configure EXPO_PUBLIC_API_BASE_URL for this API and EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY for that same staging database. Build a new native iOS binary with Expo. Expo Go and older TestFlight binaries lack the WebRTC module.
4. Use a test account for the checks below. Keep the manual form available. Review privacy disclosures for microphone audio and training data before release.

## Acceptance checks

- From the first plan step choose Start with a conversation. Confirm the microphone is requested only after tapping Start voice call. Try denial, interruption, mute, backgrounding, timeout and hangup. Check that the microphone indicator disappears after leaving.
- During a call, say a race date or pace, pause and check that Your words shows the transcript separately from Pip's caption. Try a second turn immediately, mute and resume, hang up and redial. The previous call's words should not appear. Transcription can arrive after Pip starts speaking and is an approximate guide, not necessarily exactly what the voice model understood.
- Describe a named race, exact date, fear, time target and experience. Give hours, a rest day and doubles preference. Verify the goal and preferences on the draft. Closing the draft must leave the form untouched. Review plan settings must allow corrections before Generate my plan. Confirm no history is provided on intake unless the toggle is enabled.
- From Today, ask about recent performance. The coach receives plan notes, upcoming sessions through next Sunday and up to 60 entries from 28 days. Ask to shorten an eligible aerobic session or move it within the week. Confirm the preview and verify Today and Schedule after refresh. Repeat with a stale calendar, completed session, occupied day and rest day. No write should survive a rejected request.
- Verify the saved plan's weeks, flattened days and session row agree. Session dates, durations and plan metadata must survive subsequent enrichment. The client retains no call transcript or audio. Reviewed intake notes are part of a generated plan.

## Boundaries

Voice can propose one change per call. It cannot change race dates on active plans, add volume, rewrite intervals, move doubles or edit protected workouts. Race names and targets are athlete-provided context. No course lookup or race verification is performed. The coach can discuss uncertainty. It cannot guarantee a finish time.

## Tests

Run npm run test:plans and npm run plan:quality from the root, then npm run typecheck in mobile. The optional isolated database smoke test uses @electric-sql/pglite installed locally with npm install --no-save --package-lock=false @electric-sql/pglite. Run node scripts/voice-coach-db.test.mjs from the repo root. It creates an in-memory database and never opens a production connection.

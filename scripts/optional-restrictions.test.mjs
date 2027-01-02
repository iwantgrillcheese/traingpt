// Synthetic finalize/save only. No live model and no real athlete records.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, addWeeks, formatISO, startOfWeek } from 'date-fns';
import { load } from './helpers/load-ts.mjs';

const iso = date => formatISO(date, { representation: 'date' });
const start = startOfWeek(new Date(), { weekStartsOn: 1 });
const raceDate = iso(addDays(addWeeks(start, 19), 6));
class AuthError extends Error {}

async function finalize({ coachingReview, athleteNotes = '', athleteContext, finishGoal, preferencesText, agent, engine } = {}) {
  const calls = [];
  const query = {};
  for (const method of ['select', 'eq', 'gte', 'order', 'limit', 'range']) query[method] = () => query;
  query.abortSignal = async () => ({ data: [], error: null });
  const route = await load('app/api/finalize-plan/route.ts', {
    ...(agent ? { openai: { default: class { responses = { create: agent }; } } } : {}),
    'next/server': { NextResponse: { json: Response.json } },
    '@/lib/supabase/server': {
      AuthError,
      assertSameUser: () => {},
      requireUser: async () => ({ id: 'synthetic-athlete' }),
      createRouteSupabaseClient: async () => ({
        from: () => query,
        rpc: async (name, args) => {
          calls.push({ name, args });
          return { data: { plan_id: 'saved-plan', sessions_created: args.p_sessions.length }, error: null };
        },
      }),
    },
  });
  const response = await route.POST(new Request('https://example.invalid/api/finalize-plan', {
    method: 'POST',
    body: JSON.stringify({
      clientUserId: 'synthetic-athlete',
      coachingReview,
      planType: 'running',
      raceType: 'Half Marathon',
      raceDate,
      maxHours: 8,
      experience: 'Intermediate',
      restDay: 'Monday',
      athleteNotes,
      athleteContext,
      finishGoal,
      preferencesText,
      ...(engine ? { engine } : {}),
    }),
  }));
  return { response, payload: await response.json(), calls };
}

const recorded = result => result.calls[0].args.p_plan;
function assertNotReported(result) {
  assert.equal(result.response.status, 200, result.payload.error);
  assert.equal(result.calls.length, 1);
  assert.equal(result.calls[0].name, 'replace_plan_and_sessions');
  const plan = recorded(result);
  for (const record of [
    result.payload.restrictions,
    result.payload.plan.params.assessment.restrictions,
    plan.params.assessment.restrictions,
    plan.metadata.restrictions,
  ]) {
    assert.equal(record.status, 'not_reported');
    assert.equal(record.reviewed, false);
    assert.deepEqual(Object.keys(record).sort(), ['reviewed', 'status']);
  }
  assert.equal(JSON.stringify(plan).includes('"status":"clear"'), false);
  assert.notEqual(plan.params.assessment.restrictions.reviewed, true);
}

test('not_reported and omission save without claiming clearance', async () => {
  const note = 'Knee sometimes feels stiff after long days.';
  const omitted = await finalize({ athleteNotes: note });
  const explicit = await finalize({
    athleteNotes: note,
    coachingReview: { safety: 'not_reported', levels: { run: 'regular' }, minutes: { run: '90' } },
  });
  assertNotReported(omitted);
  assertNotReported(explicit);
  const legacy = await finalize({ coachingReview: { safety: 'clear', minutes: { run: '90' } } });
  assert.equal(legacy.response.status, 200, legacy.payload.error);
  for (const record of [legacy.payload.restrictions, recorded(legacy).metadata.restrictions, recorded(legacy).params.assessment.restrictions]) {
    assert.equal(record.status, 'clear');
    assert.equal(record.reviewed, true);
  }
  assert.equal(JSON.stringify(explicit.payload.plan.params.assessment.cautious), JSON.stringify(legacy.payload.plan.params.assessment.cautious));
  assert.equal(JSON.stringify(explicit.payload.plan.params.assessment.baseline), JSON.stringify(legacy.payload.plan.params.assessment.baseline));
});

test('hold, unresolved notes, previous context and invalid status do not save', async () => {
  const context = {
    version: 1,
    sourceNotes: '',
    confirmedAt: '2026-09-30T12:00:00Z',
    context: { preferences: [{ text: 'No running until cleared.', strength: 'context' }] },
  };
  for (const input of [
    { coachingReview: { safety: 'hold' } },
    { coachingReview: { safety: 'not_reported' }, athleteNotes: 'No running until cleared.' },
    { athleteNotes: 'My doctor told me to stop.' },
    { coachingReview: { safety: 'not_reported' }, athleteContext: context },
    { athleteContext: context },
    { coachingReview: { safety: 'clear' }, preferencesText: 'Avoid running until cleared.' },
    { coachingReview: { safety: 'pending' } },
    { coachingReview: { safety: 'unknown' } },
    { coachingReview: { safety: 'cleared' }, athleteNotes: 'ordinary note' },
  ]) {
    const held = await finalize(input);
    assert.equal(held.response.status, 422, JSON.stringify(held.payload));
    assert.equal(held.calls.length, 0);
    assert.equal(held.payload.plan, undefined);
    assert.notEqual(held.payload.restrictions?.status, 'clear');
    assert.notEqual(held.payload.restrictions?.reviewed, true);
  }
});

test('v2 mobile review saves not_reported and does not replace a plan on hold', async () => {
  const block = { focus: 'balanced', objective: 'Build durability' };
  const agent = async request => ({
    output_text: JSON.stringify(request.instructions.includes('Independently')
      ? { approved: true, summary: 'Checked' }
      : { base: block, build: block, peak: block, assessment: 'Template', reason: 'No logs', pace: 'standard' }),
  });
  const coachingReview = {
    safety: 'not_reported',
    levels: { run: 'regular' },
    minutes: { run: '90' },
    longest: { run: '45' },
    power: false,
  };
  const saved = await finalize({ agent, engine: 'v2', coachingReview, athleteNotes: 'Knee sometimes feels stiff after long days.' });
  assert.equal(saved.response.status, 200, saved.payload.error);
  assert.equal(saved.calls.length, 1);
  assert.equal(saved.calls[0].name, 'replace_plan_and_sessions');
  const plan = recorded(saved);
  assert.equal(plan.metadata.source, 'coach-v2');
  for (const record of [saved.payload.restrictions, plan.params.assessment.restrictions, plan.metadata.restrictions]) {
    assert.equal(record.status, 'not_reported');
    assert.equal(record.reviewed, false);
  }
  assert.equal(JSON.stringify(plan).includes('"status":"clear"'), false);
  for (const input of [
    { coachingReview: { ...coachingReview, safety: 'hold' } },
    { coachingReview, athleteNotes: 'No running until cleared.' },
  ]) {
    const held = await finalize({ agent, engine: 'v2', ...input });
    assert.equal(held.response.status, 422, JSON.stringify(held.payload));
    assert.equal(held.calls.length, 0);
    assert.equal(held.payload.plan, undefined);
  }
});

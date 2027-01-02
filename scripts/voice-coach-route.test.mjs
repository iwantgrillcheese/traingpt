import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './helpers/load-ts.mjs';

const today = '2027-01-02';
const audioSdp = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n';
const intake = { mode: 'intake', today, sdp: audioSdp, transcribe: true };
const planId = '00000000-0000-4000-8000-000000000001';
const slot = {
  slot: 0, date: '2027-01-03', title: 'Long Run',
  minutes: 55, editable: true, shortenOnly: true, sport: 'run'
};
const week = { ...intake, mode: 'week', planId, schedule: [slot], tourWeek: today };
const explicitZones = { easy: { low: 130, high: 145 }, threshold: { low: 165, high: 175 } };
const marker = 'PRIVATE_EXTERNAL_HISTORY_MUST_NOT_LEAK';
const plan = {
  params: { raceType: 'Half Ironman (70.3)', raceDate: '2027-04-03', finishGoal: 'Finish',
    bikeFTP: 245, runPace: '4:45 / km', swimPace: '1:45 / 100m', runHrZones: explicitZones,
    athleteNotes: 'Keep weekends for long sessions',
    stravaHistorySummary: marker, assessment: { restrictions: { status: 'not_reported' }, baseline: marker } },
  metadata: { coachStrategy: { goalReview: marker } },
  weeks: [{ startDate: today, phase: 'Base', days: { [slot.date]: [
    { title: slot.title, durationMinutes: slot.minutes, priority: 'anchor' },
  ] } }],
};
class AuthError extends Error {}
const mockKey = 'not-a-real-api-key';

async function routeHarness({ env = { OPENAI_API_KEY: mockKey }, authError = false, ownedPlan = plan, provider } = {}) {
  const calls = [], filters = [], tables = [];
  let bearer;
  const query = {
    select() { return this; },
    eq(k, v) { filters.push([k, v]); return this; },
    async maybeSingle() { return { data: ownedPlan ? { plan: ownedPlan } : null }; },
  };
  const route = await load('app/api/voice-coach/route.ts', {
    '@/lib/supabase/server': {
      AuthError,
      async createRouteSupabaseClient(req) {
        bearer = req.headers.get('authorization');
        return { from(table) { tables.push(table); return query; } };
      },
      async requireUser() {
        if (authError) throw new AuthError('expired');
        return { id: 'test-athlete', user_metadata: {
          fitness_tests_v1: [
            { sport: 'run', value: 290, method: 'run', date: '2026-12-22' },
            { sport: 'bike', value: 190, method: 'bike', date: '2025-01-01' },
          ],
          training_defaults: { 'Run threshold': 170 },
        } };
      },
    },
  }, env, {
    FormData,
    fetch: async (url, options) => {
      // No real requests or account data; provider is always synthetic.
      assert.equal(url, 'https://api.openai.com/v1/realtime/calls');
      assert.equal(options.headers.Authorization, 'Bearer ' + mockKey);
      assert.equal(options.body.get('sdp'), audioSdp);
      calls.push(JSON.parse(options.body.get('session')));
      return provider ? provider() : new Response(audioSdp);
    },
  });
  const post = (body = intake, token = 'mock-jwt', headers = {}) => route.POST(new Request('https://example.org/api/voice-coach', {
    method: 'POST',
    headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));
  return { post, calls, filters, tables, getBearer: () => bearer };
}

test('unauthenticated and expired client JWTs reject before any billable side effect', async () => {
  const anon = await routeHarness();
  const noToken = await anon.post(intake, '');
  assert.equal(noToken.status, 401);
  assert.equal((await noToken.json()).error, 'Sign in again.');
  assert.equal(noToken.headers.get('cache-control'), 'no-store');
  assert.equal(anon.calls.length, 0);
  const expired = await routeHarness({ authError: true });
  assert.equal((await expired.post(intake, 'expired-jwt')).status, 401);
  assert.equal(expired.getBearer(), 'Bearer expired-jwt');
  assert.equal(expired.calls.length, 0);
});

test('missing provider key and explicit disable are truthful and do not contact provider', async () => {
  for (const env of [{}, { OPENAI_API_KEY: mockKey, VOICE_COACH_ENABLED: 'false' }]) {
    const h = await routeHarness({ env });
    const r = await h.post();
    assert.equal(r.status, 503);
    assert.match((await r.json()).error, /Voice is unavailable/);
    assert.equal(h.calls.length, 0);
  }
});

test('invalid mode, dates, video and malformed or oversized body fail before provider', async () => {
  const h = await routeHarness();
  for (const body of [
    '{', null, [], { ...intake, mode: 'admin' }, { ...intake, today: '2027-02-30' },
    { ...intake, sdp: audioSdp + 'm=video 9 RTP/SAVPF 96' },
    { ...intake, sdp: 'v=0' }, { ...week, planId: undefined },
    { ...week, schedule: [{ ...slot, slot: 1 }] },
  ]) assert.equal((await h.post(body)).status, 400);
  assert.equal((await h.post({ ...intake, extra: 'x'.repeat(61000) })).status, 413);
  assert.equal(h.calls.length, 0);
});

test('actual native SDP intake shape returns SDP; opt-in captions and current first-party tests only', async () => {
  const h = await routeHarness();
  for (const transcribe of [undefined, true]) {
    const r = await h.post({ ...intake, transcribe, history: true, log: [marker] });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/sdp');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(await r.text(), audioSdp);
  }
  assert.equal(h.calls[0].model, 'gpt-realtime-2.1');
  assert.equal(h.calls[0].reasoning.effort, 'low');
  assert.equal(h.calls[0].audio.input.transcription, undefined);
  assert.equal(h.calls[1].audio.input.transcription.model, 'gpt-transcribe');
  assert.equal(h.calls[1].tools[0].name, 'draft_plan');
  assert.match(h.calls[1].instructions, /review and tap to confirm/);
  assert.match(h.calls[1].instructions, /"currentTests":\[\{"sport":"run","value":290/);
  assert.doesNotMatch(h.calls[1].instructions, new RegExp(marker));
  assert.deepEqual(h.tables, []);
  assert.equal(h.calls[1].audio.output.voice, 'marin');
  assert.deepEqual(h.calls[1].output_modalities, ['audio']);
});

test('week and tour read only owned plan; explicit HR, targets and sanitized schedule survive', async () => {
  const h = await routeHarness();
  const r = await h.post({ ...week, schedule: [{ ...slot, external: marker }], log: [marker] });
  assert.equal(r.status, 200);
  assert.deepEqual(h.tables, ['plans']);
  assert.deepEqual(h.filters, [['user_id', 'test-athlete'], ['id', planId]]);
  const session = h.calls[0];
  assert.equal(session.tools[0].name, 'propose_change');
  assert.match(session.instructions, /"runningZones":\{"easy":\{"low":130,"high":145\},"threshold":\{"low":165,"high":175\}\}/);
  assert.match(session.instructions, /"value":"245 W"/);
  assert.match(session.instructions, /"shortenOnly":true/);
  assert.match(session.instructions, /Long Run · 55 min/);
  assert.doesNotMatch(session.instructions, new RegExp(marker));
  assert.match(session.instructions, /"restrictionStatus":"not_reported"/);
  assert.match(session.instructions, /No change is saved by this call/);
});

test('missing owned plan sends no request; missing explicit HR never inferred', async () => {
  const missing = await routeHarness({ ownedPlan: null });
  assert.equal((await missing.post(week)).status, 409);
  assert.equal(missing.calls.length, 0);
  const unknown = await routeHarness({
    ownedPlan: { ...plan, params: { ...plan.params, runHrZones: undefined } },
  });
  assert.equal((await unknown.post(week)).status, 200);
  assert.match(unknown.calls[0].instructions, /never infer zones/);
  assert.doesNotMatch(unknown.calls[0].instructions, /"runningZones":|"runHrZones":|\u003c145|145–152/);
});

test('explicit hold permits conversation but disables mutation proposal tool', async () => {
  const h = await routeHarness({ ownedPlan: { ...plan, params: {
    ...plan.params, assessment: { restrictions: { status: 'hold' } },
  } } });
  assert.equal((await h.post(week)).status, 200);
  assert.deepEqual(h.calls[0].tools, []);
  assert.match(h.calls[0].instructions, /This saved plan has a confirmed hold/);
  assert.match(h.calls[0].instructions, /"restrictionStatus":"hold"/);
});

test('honors configured model without reasoning for previous realtime models', async () => {
  const h = await routeHarness({ env: { OPENAI_API_KEY: mockKey, VOICE_COACH_MODEL: 'gpt-realtime-1.5' } });
  assert.equal((await h.post()).status, 200);
  assert.equal(h.calls[0].model, 'gpt-realtime-1.5');
  assert.equal(h.calls[0].reasoning, undefined);
});

test('provider failures and invalid SDP return generic JSON without exposing upstream content', async () => {
  for (const provider of [() => new Response(marker, { status: 401 }), () => new Response(marker)]) {
    const h = await routeHarness({ provider });
    const r = await h.post();
    assert.equal(r.status, 503);
    assert.match((await r.json()).error, /could not connect/);
  }
});

test('six-per-hour per-instance throttle blocks seventh setup attempt', async () => {
  const h = await routeHarness();
  for (let i = 0; i < 6; i++) assert.equal((await h.post()).status, 200);
  assert.equal((await h.post()).status, 429);
  assert.equal(h.calls.length, 6);
});

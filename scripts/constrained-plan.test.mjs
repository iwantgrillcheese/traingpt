// node --experimental-vm-modules --experimental-strip-types --test scripts/constrained-plan.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { load } from './helpers/load-ts.mjs';
import { constrainedPlanOffer, deliveredLoad, raceBuildGaps, recommendedBuildWeeks } from '../utils/constrainedPlan.ts';

const params = { raceType: 'Half Ironman (70.3)', raceDate: '2027-04-11', maxHours: 5 };
const rows = [
  { date: '2027-01-09', sport: 'bike', title: 'Long Ride', duration: 100 },
  { date: '2027-01-10', sport: 'run', title: 'Long Run', duration: 65 },
  { date: '2027-01-08', sport: 'swim', title: 'Swim Technique', duration: 30 },
  { date: params.raceDate, sport: 'run', title: 'Long Run', duration: 120, raw: { type: 'race_day' } },
  { date: '2027-04-12', sport: 'bike', title: 'Long Ride', duration: 200 },
];
const gaps = raceBuildGaps(rows, params.raceDate, { longRide: 150, longRun: 75 });
const input = { userId: 'one', params, startDate: '2027-01-04', gaps, v2: false, useStravaHistory: false };
const checked = { ok: true, warnings: [] };

test('only positive pre-race anchors and passing final plans are eligible', () => {
  assert.deepEqual(gaps.map(g => [g.peak, g.target]), [[100, 150], [65, 75]]);
  const missing = raceBuildGaps(rows.slice(1), params.raceDate, { longRide: 150, longRun: 75 });
  assert.equal(constrainedPlanOffer({ ...input, gaps: missing }, rows.slice(1), checked), undefined);
  assert.equal(constrainedPlanOffer(input, rows, { ...checked, ok: false }), undefined);
  assert.equal(constrainedPlanOffer(input, rows, { ok: true, warnings: ['Week 1: training scheduled on selected rest day Monday.'] }), undefined);
  assert.equal(constrainedPlanOffer(input, [...rows, { ...rows[0], duration: 140 }], checked), undefined);
  for (const sport of ['bike', 'run', 'swim']) {
    const without = rows.filter(row => row.sport !== sport);
    const substitute = { sport, date: '2027-01-08', duration: 30 };
    for (const change of [{ duration: 0 }, { duration: null }, { date: params.raceDate },
      { date: '2027-04-15' }, { raw: { type: 'race_day' } }]) {
      assert.equal(constrainedPlanOffer(input, [...without, { ...substitute, ...change }], checked), undefined);
    }
  }
  const secondary = { ...rows[0], duration: 250, raw: { type: 'race_day' } };
  assert.deepEqual(raceBuildGaps([...rows, secondary], params.raceDate, { longRide: 150, longRun: 75 }), gaps);
});

test('confirmation binds the user, effective inputs and exact shortfalls', () => {
  const { token, accepted } = constrainedPlanOffer(input, rows, checked);
  assert.equal(accepted, false);
  assert.equal(constrainedPlanOffer(input, rows, checked, token).accepted, true);
  const supporting = duration => rows.map(row => row.sport === 'swim' ? { ...row, duration } : row);
  assert.equal(constrainedPlanOffer(input, supporting(35), checked, token).accepted, true);
  assert.equal(constrainedPlanOffer(input, supporting(150), checked, token), undefined);
  for (const change of [
    { userId: 'two' }, { params: { ...params, raceDate: '2027-04-18' } },
    { params: { ...params, restDay: 'Friday' } }, { coachingReview: { minutes: { run: '60' } } },
    { gaps: [{ ...gaps[0], peak: 99 }, gaps[1]] }, { gaps: [{ ...gaps[0], target: 180 }, gaps[1]] },
  ]) assert.equal(constrainedPlanOffer({ ...input, ...change }, rows, checked, token).accepted, false);
});

// Calendar-only doubles for this dependency-free checkout. Exercise the real
// route, scaffolds, guards, validator, conversion and critique response parser.
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monday = d => addDays(d, -((d.getDay() + 6) % 7));
const iso = d => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
const calendar = {
  addDays, addWeeks: (d, n) => addDays(d, 7 * n), startOfWeek: monday,
  differenceInCalendarWeeks: (a, b) => Math.round((monday(a) - monday(b)) / 604800000),
  parseISO: s => new Date(s + 'T00:00:00'), formatISO: iso, isValid: d => Number.isFinite(+d),
  isLeapYear: d => new Date(d.getFullYear(), 1, 29).getMonth() === 1,
  format: d => d.toLocaleDateString('en-US', { weekday: 'long' }),
};

test('legacy and V2 offers require matching acceptance and independent approval before atomic save', async t => {
  const now = Date.parse('2027-01-04T12:00:00Z');
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const createContext = vm.createContext;
  t.mock.method(vm, 'createContext', globals => createContext({...globals,Date:Clock}));
  const writes = [], reviews = [];
  let verdict = false;
  let regeneration, historyReads = 0, emptyHistory = false;
  let budgetRows;
  const assessment = await load('utils/planAssessment.ts');
  const query = {
    select() { return this; }, eq(key, value) { assert.equal(key, 'user_id'); assert.equal(value, 'one'); return this; },
    gte() { return this; }, order() { return this; }, limit() { return this; }, range() { return this; },
    async abortSignal() {
      historyReads++;
      if (emptyHistory) return { data: [] };
      return { data: [{ sport_type: 'Ride', moving_time: 3600, distance: 20000,
        start_date: new Date(now - 86400000).toISOString() }] };
    },
  };
  const route = await load('app/api/finalize-plan/route.ts', {
    '@/utils/constrainedPlan': {raceBuildGaps, recommendedBuildWeeks, deliveredLoad, constrainedPlanOffer(...args) {
      budgetRows = args[1];
      return constrainedPlanOffer(...args);
    }},
    'date-fns': calendar,
    'next/server': { NextResponse: { json: Response.json } },
    '@/utils/requestCoachStrategy': { requestCoachStrategy: async () => null },
    '@/utils/planAssessment': { ...assessment, applyBaseline(weeks, ...args) {
      const changes = assessment.applyBaseline(weeks, ...args);
      // Simulate a different generation with identical athlete inputs.
      regeneration?.(weeks.flatMap(w => Object.entries(w.days)
        .filter(([date]) => date >= iso(new Date(now))).flatMap(([,slots]) => slots)));
      return changes;
    } },
    '@/lib/supabase/server': {
      AuthError: class extends Error {}, assertSameUser: () => {},
      requireUser: async () => ({ id: 'one' }),
      createRouteSupabaseClient: async () => ({ from(table) { assert.equal(table, 'strava_activities'); return query; },
        rpc: async (name, args) => {
        assert.equal(name, 'replace_plan_and_sessions');
        writes.push(args);
        return { data: { plan_id: 'synthetic' } };
      } }),
    },
    openai: { default: class {
      responses = { create: async request => {
        if (!request.instructions.includes('Independently')) {
          const block = { focus: 'balanced', objective: 'Build durability' };
          return { output_text: JSON.stringify({ base: block, build: block, peak: block,
            assessment: 'Returning', reason: 'Rebuild', pace: 'standard' }) };
        }
        assert.match(request.instructions, /Independently/);
        reviews.push(JSON.parse(request.input));
        return { output_text: JSON.stringify({ approved: verdict, summary: 'Synthetic review' }) };
      } };
    } },
  });
  const body = { ...params, maxHours: 9, raceDate: iso(addDays(monday(new Date(now)), 97)),
    clientUserId: 'one', useStravaHistory: false, planType: 'triathlon', experience: 'Intermediate',
    restDay: 'Monday', twoADaysAllowed: true, coachingReview: { safety: 'clear',
      levels: { bike: 'returning', run: 'returning' }, minutes: { bike: '30', run: '20' } } };
  const post = async (token, status, extra = {}) => {
    const response = await route.POST(new Request('https://example.invalid', { method: 'POST',
      body: JSON.stringify({ ...body, ...extra, acceptConstrainedPlanToken: token }) }));
    const result = await response.json();
    assert.equal(response.status, status, result.error);
    return result;
  };
  const offer = await post(undefined, 200);
  assert.equal(offer.code, undefined);
  assert.match(offer.readinessWarnings.join(' '), /not a race-ready promise/);
  const token = offer.constrainedPlanToken;
  assert.ok(token, JSON.stringify(offer.readinessWarnings));
  assert.notEqual(offer.plan.metadata.constrainedPlan?.accepted, true);
  assert.equal(writes.length, 1);
  const wrong = await post('wrong', 200);
  assert.equal(wrong.constrainedPlanToken, token);
  assert.notEqual(wrong.plan.metadata.constrainedPlan?.accepted, true);
  assert.notEqual((await post(token, 200, { maxHours: 10 })).constrainedPlanToken, token);
  regeneration = slots => {
    for (const s of slots) if (s.type === 'long_ride') s.durationMinutes -= 1;
  };
  const changed = await post(token, 200);
  assert.ok(changed.constrainedPlanToken && changed.constrainedPlanToken !== token);
  assert.notEqual(changed.plan.metadata.constrainedPlan?.accepted, true);
  let oversized;
  regeneration = slots => {
    oversized = slots.find(s => s.sport === 'swim');
    oversized.durationMinutes = 600;
  };
  const writesBeforeBudget = writes.length;
  const overBudget = await post(token, 422);
  assert.ok(oversized.durationMinutes > body.maxHours * 60);
  assert.ok(budgetRows.some(s => s.sport === 'swim' && s.date >= iso(new Date(now)) && s.duration === 600));
  assert.equal(overBudget.constrainedPlanToken, undefined);
  assert.equal(writes.length, writesBeforeBudget);
  regeneration = undefined;
  assert.equal(reviews.length, 0);
  assert.equal((await post(token, 422)).code, 'COACH_REVIEW');
  assert.equal(writes.length, writesBeforeBudget);
  verdict = 'true';
  const unavailable = await post(token, 200);
  assert.equal(unavailable.plan.metadata.review.unavailable, true);
  assert.equal(unavailable.plan.metadata.review.approved, false);
  assert.notEqual(unavailable.plan.metadata.review.independentApproval, true);
  verdict = true;
  let swim;
  regeneration = slots => {
    swim = slots.find(s => s.sport === 'swim');
    swim.durationMinutes += 1;
  };
  await post(token, 200, { gaps: [] });
  regeneration = undefined;
  assert.ok(writes.length > writesBeforeBudget);
  const { p_plan, p_sessions } = writes.at(-1);
  assert.equal(p_plan.metadata.constrainedPlan.accepted, true);
  assert.deepEqual(JSON.parse(JSON.stringify(p_plan.metadata.constrainedPlan.gaps)), offer.gaps);
  assert.equal(p_plan.metadata.review.approved, true);
  const manual = reviews.at(-1);
  assert.equal(historyReads, 0);
  assert.equal(manual.record.bike.month.sessions, 0);
  assert.equal(manual.paths, undefined);
  assert.equal(manual.assessment.levels.bike, 'returning');
  assert.equal(manual.assessment.baseline.bike, 30);
  assert.equal(manual.assessment.baseline.run, 20);
  assert.equal(manual.assessment.sources.run, 'athlete');
  const calendarReviewed = manual.calendar;
  assert.ok(calendarReviewed[0].workouts.some(([, title, minutes]) => title === swim.title && minutes === swim.durationMinutes));
  assert.equal(calendarReviewed.length, 14);
  for (const [i, week] of calendarReviewed.entries()) {
    const delivered = p_sessions.filter(s => Object.hasOwn(p_plan.weeks[i].days, s.date) && s.raw.type !== 'race_day');
    assert.ok(delivered.reduce((sum, s) => sum + s.duration, 0) <= 540);
    for (const s of delivered) assert.ok(week.workouts.some(([date, title, minutes]) =>
      date === s.date && title === s.raw.title && minutes === s.duration));
  }
  assert.deepEqual(raceBuildGaps(p_sessions, body.raceDate, { longRide: 150, longRun: 75 }), offer.gaps);

  const v2 = { engine: 'v2', coachingReview: { ...body.coachingReview, minutes: { bike: '0', run: '60', swim: '60' } } };
  const blocked = await post(token, 200, { ...v2, coachingReview: { ...v2.coachingReview,
    minutes: { bike: '0', run: '0', swim: '60' } } });
  assert.match(blocked.readinessWarnings.join(' '), /not a race-ready promise/);
  assert.equal(blocked.constrainedPlanToken, undefined);
  assert.equal(blocked.plan.metadata.review.approved, true);
  const proposed = await post(token, 200, v2);
  assert.ok(proposed.projectedWeeks > 14);
  assert.ok(proposed.constrainedPlanToken, proposed.error);
  const before = reviews.length;
  const acceptedV2 = await post(proposed.constrainedPlanToken, 200, v2);
  assert.equal(reviews.length, before + 1);
  assert.equal(acceptedV2.plan.metadata.constrainedPlan.accepted, true);
  assert.equal(acceptedV2.plan.metadata.constrainedPlan.projectedWeeks, proposed.projectedWeeks);
  assert.deepEqual(raceBuildGaps(writes.at(-1).p_sessions, body.raceDate, { longRide: 150, longRun: 75 }), proposed.gaps);
  const rides = reviews.at(-1).calendar.map(w => w.workouts.find(([, title]) => title === 'Long Ride')?.[2] ?? 0);
  const peak = Math.max(...rides);
  assert.equal(peak, proposed.gaps.find(g => g.sport === 'bike').peak);
  assert.ok(rides[0] > 0 && rides[0] < peak && rides.at(-2) < peak && rides.at(-1) < peak, rides.join(','));

  const normal = await post(undefined, 200, { raceType: 'Olympic' });
  assert.equal(normal.plan.metadata.constrainedPlan, undefined);
  assert.equal(reviews.length, before + 1);

  for (const [options, unsharedToken, bikeMinutes] of [[{}, token, 30], [v2, proposed.constrainedPlanToken, 0]]) {
    for (const useStravaHistory of [undefined, null, false, 'true', true]) {
      // JSON.stringify omits undefined, exercising clients without the field.
      const request = { ...options, useStravaHistory };
      const consent = useStravaHistory === true;
      const reads = historyReads;
      const offered = await post(undefined, 200, request);
      assert.ok(offered.constrainedPlanToken);
      assert.equal(offered.constrainedPlanToken === unsharedToken, !consent);
      const saved = await post(offered.constrainedPlanToken, 200, request);
      assert.equal(historyReads - reads, consent ? 2 : 0, 'only explicit opt-in permits a scoped lookup per request');
      assert.equal(saved.stravaCalibrated, consent);
      assert.equal(Boolean(saved.plan.params.stravaHistorySummary), consent);
      const review = reviews.at(-1);
      assert.equal(review.record.bike.month.sessions, consent ? 1 : 0);
      assert.equal(review.record.bike.month.longest, consent ? 60 : null);
      if (!consent) assert.deepEqual(review.record, manual.record);
      if (!options.engine) assert.equal(review.paths, undefined);
      assert.equal(review.assessment.baseline.bike, bikeMinutes);
      assert.equal(review.assessment.sources.bike, 'athlete');
    }
    // Consent itself must change the fingerprint even if no activities exist.
    emptyHistory = true;
    const renewed = await post(unsharedToken, 200, { ...options, useStravaHistory: true });
    assert.ok(renewed.constrainedPlanToken && renewed.constrainedPlanToken !== unsharedToken);
    emptyHistory = false;
  }
});

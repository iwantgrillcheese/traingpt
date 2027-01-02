import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { addDays, addWeeks, formatISO, startOfWeek } from 'date-fns';

import { load } from './helpers/load-ts.mjs';

const iso = date => formatISO(date, { representation: 'date' });
const start = startOfWeek(new Date(), { weekStartsOn: 1 });
const builder = await load('utils/buildRunningScaffold.ts');
const validator = await load('utils/validateGeneratedPlan.ts');
const targets = await load('utils/runTargets.ts');
const triathlon = await load('utils/buildTriathlonScaffold.ts');
const constraints = await load('utils/enforceTriathlonScheduleConstraints.ts');
const completion = await load('utils/sessionCompletion.ts');
const adaptation = await load('utils/adaptNextWeek.ts');
const weeklySummary = await load('utils/getWeeklySummary.ts');
const pauseHelpers = await load('utils/trainingPause.ts');
const secondary = await load('utils/secondaryEvent.ts');
const printable = await load('utils/printablePlan.ts');

test('print grouping follows persisted repositioned session dates and retains details', () => {
  const plan = { weeks: [{ startDate: '2027-01-04', phase: 'Build' }, { startDate: '2027-01-11', phase: 'Taper' }] };
  const session = { id: 's1', date: '2027-01-12', sport: 'Run', title: 'Moved Run', duration: 45, details: 'Easy conversational running' };
  const weeks = printable.printableWeeks(plan, [session]);
  assert.equal(weeks[0].sessions.length, 0);
  assert.equal(weeks[1].sessions[0].details, session.details);
  assert.equal(weeks[1].number, 2);
  assert.equal(weeks[1].phase, 'Taper');
});

test('two event plan reallocates existing volume, retains swim/bike, tapers and recovers', () => {
  const params = { raceType: 'Half Ironman (70.3)', raceDate: '2027-06-20', maxHours: 10, restDay: 'Monday', twoADaysAllowed: true,
    secondaryEvent: { raceType: 'Marathon', raceDate: '2027-03-21' } };
  const weeks = Array.from({ length: 16 }, (_, i) => triathlon.buildTriathlonWeekScaffold({ userParams: params, index: i, totalWeeks: 24,
    weekMeta: { label: `Week ${i+1}`, startDate: iso(addWeeks(new Date('2027-01-04T12:00:00'), i)), phase: 'Build', deload: false } }));
  const integrated = secondary.integrateSecondaryEvent(weeks, params);
  const final = constraints.enforceTriathlonScheduleConstraints({ weeks: integrated, ...params, secondaryRaceDate: params.secondaryEvent.raceDate }).weeks;
  const minutes = week => Object.values(week.days).flat().reduce((sum, s) => sum + (s.type === 'race_day' ? 0 : s.durationMinutes ?? 0), 0);
  for (let i=0;i<final.length;i++) {
    assert.ok(minutes(final[i]) <= params.maxHours*60);
    assert.ok(minutes(integrated[i]) <= minutes(weeks[i]));
    if (!/Taper|Recovery/.test(final[i].phase)) {
      assert.ok(Object.values(final[i].days).flat().some(s => s.sport === 'swim'));
      assert.ok(Object.values(final[i].days).flat().some(s => s.sport === 'bike'));
    }
  }
  const eventWeek = final.find(w => w.days[params.secondaryEvent.raceDate]);
  assert.equal(eventWeek.days[params.secondaryEvent.raceDate][0].type, 'race_day');
  assert.match(eventWeek.days[params.secondaryEvent.raceDate][0].title, /Secondary/);
  assert.equal(final.find(w => w.startDate === '2027-03-22').phase, 'Recovery');
  assert.equal(final.find(w => w.startDate === '2027-03-08').phase, 'Taper');
});

test('secondary conflicts and explicit priority are validated; single-goal plan is untouched', () => {
  const primary = { raceType: 'Half Ironman (70.3)', raceDate: '2027-06-20', maxHours: 10 };
  assert.throws(() => secondary.normalizeSecondaryEvent({ raceType: 'Marathon', raceDate: '2027-06-13' }, primary), /too close/);
  assert.throws(() => secondary.normalizeSecondaryEvent({ raceType: 'Marathon', raceDate: '2027-05-23' }, primary), /Confirm/);
  assert.ok(secondary.normalizeSecondaryEvent({ raceType: 'Marathon', raceDate: '2027-05-23', primaryPriorityConfirmed: true }, primary));
  assert.throws(() => secondary.normalizeSecondaryEvent({ raceType: 'Marathon', raceDate: '2027-03-21' }, { ...primary, maxHours: 5 }), /weekly hours/);
  const weeks = [{ days: {} }];
  assert.equal(secondary.integrateSecondaryEvent(weeks, primary), weeks);
});

test('paused adaptation is unchanged even with partial adherence, and pause dates stop at resume', () => {
  const week = { days: { '2027-01-14': [{ sport: 'run', title: 'Run Threshold', type: 'run_quality', durationMinutes: 60 }] } };
  const result = adaptation.adaptNextWeek({ nextWeek: week, inputs: { plannedCount: 5, completedCount: 1, complianceRatio: 0.2, missedAnchors: [], nextWeekIsRaceWeek: false, nextWeekDeload: false, trainingPaused: true } });
  assert.equal(JSON.stringify(result.week), JSON.stringify(week));
  assert.equal(result.changes.length, 0);
  const pauses = [{ started_date: '2027-01-04', resumed_date: '2027-01-08', status: 'resumed' }];
  assert.equal(pauseHelpers.dateIsPaused('2027-01-07', pauses), true);
  assert.equal(pauseHelpers.dateIsPaused('2027-01-08', pauses), false);
  assert.equal(pauseHelpers.dateIsPaused('2027-01-03', pauses), false);
  assert.equal(pauseHelpers.dateIsPaused('2027-02-01', [{ started_date: '2027-01-04', expected_return_date: '2027-01-05', status: 'paused' }]), true);
});

test('ease back in reduces existing sessions, strips quality prescriptions and preserves race', () => {
  const week = { days: { '2027-01-14': [{ sport: 'run', title: 'Run Threshold', type: 'run_quality', durationMinutes: 60, details: '60min threshold intervals' },
    { sport: 'other', title: 'Race Day', type: 'race_day', durationMinutes: 0 }] } };
  const result = adaptation.adaptNextWeek({ nextWeek: week, inputs: { plannedCount: 0, completedCount: 0, complianceRatio: 1, missedAnchors: [], nextWeekIsRaceWeek: true, nextWeekDeload: false, easeBackIn: true } });
  const [run, race] = result.week.days['2027-01-14'];
  assert.equal(run.durationMinutes, 45);
  assert.equal(run.title, 'Run Easy');
  assert.doesNotMatch(run.details, /threshold|interval/i);
  assert.equal(JSON.stringify(race), JSON.stringify(week.days['2027-01-14'][1]));
  assert.equal(week.days['2027-01-14'][0].durationMinutes, 60);
});

test('paused sessions do not reduce weekly adherence', () => {
  const date = iso(start);
  const summary = weeklySummary.getWeeklySummary([{ id: 's1', date, sport: 'Run', title: 'Easy Run', duration: 40 }], [], [], [{ started_date: date, status: 'paused' }]);
  assert.equal(summary.totalPlanned, 0);
  assert.equal(summary.totalCompleted, 0);
});

test('early linked completion retains planned date, beats legacy status, and avoids missed adaptation', () => {
  const session = { id: 's1', date: '2027-01-07', title: 'Long Run' };
  const rows = [{ session_id: 's1', date: '2027-01-07', session_title: 'Old title', status: 'done', completed_at: '2027-01-06T12:00:00Z' },
    { date: '2027-01-07', session_title: 'Long Run', status: 'skipped' }];
  assert.ok(completion.sessionIsComplete(session, rows));
  assert.ok(completion.completedEarly(session, completion.findCompletion(rows, session)));
  assert.equal(session.date, '2027-01-07');
  assert.ok(completion.sessionIsComplete({ ...session, date: '2027-01-08', title: 'Renamed run' }, rows));
  assert.equal(completion.sessionIsComplete({ ...session, id: 's2' }, rows), false);
  const result = adaptation.adaptNextWeek({ nextWeek: { days: { '2027-01-14': [{ sport: 'run', title: 'Long Run', durationMinutes: 80 }] } },
    inputs: { plannedCount: 1, completedCount: 1, complianceRatio: 1, missedAnchors: [], nextWeekIsRaceWeek: false, nextWeekDeload: false } });
  assert.equal(result.changes.length, 0);
});

test('legacy completion remains usable and skipped rows never count', () => {
  const session = { id: 'new-id', date: '2027-01-07', title: 'Long Run' };
  assert.ok(completion.sessionIsComplete(session, [{ date: session.date, session_title: ' long run ' }]));
  assert.equal(completion.sessionIsComplete(session, [{ date: session.date, session_title: session.title, status: 'skipped' }]), false);
  assert.equal(completion.completedEarly(session, { date: session.date, session_title: session.title }), false);
});

test('weekly summary counts manual completion even alongside unrelated Strava activity', () => {
  const date = iso(start);
  const session = { id: 's1', date, sport: 'Run', title: 'Easy Run', duration: 40 };
  const summary = weeklySummary.getWeeklySummary([session], [{ session_id: 's1', date, session_title: session.title, status: 'done', completed_at: new Date().toISOString() }],
    [{ id: 'a1', sport_type: 'Swim', start_date: date + 'T12:00:00Z', moving_time: 600, distance: 100 }]);
  assert.equal(summary.totalCompleted, 1);
  assert.equal(summary.adherence, 100);
});

test('sport availability survives scaffold and guard, including conflicting preferred days', () => {
  const params = { raceType: '70.3', raceDate: '2027-06-20', maxHours: 10, restDay: 'Monday',
    twoADaysAllowed: true, sportAvailability: { swim: ['Wednesday', 'Thursday'], bike: ['Tuesday', 'Thursday', 'Saturday'], run: ['Tuesday', 'Wednesday', 'Friday', 'Sunday'] } };
  const week = triathlon.buildTriathlonWeekScaffold({ userParams: params,
    weekMeta: { label: 'Week 1', phase: 'Build', startDate: '2027-01-04', deload: false } });
  const result = constraints.enforceTriathlonScheduleConstraints({ weeks: [week], ...params });
  for (const [date, sessions] of Object.entries(result.weeks[0].days)) for (const session of sessions) {
    const day = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    if (params.sportAvailability[session.sport]) assert.ok(params.sportAvailability[session.sport].includes(day));
    assert.notEqual(day, 'Monday');
  }
});

test('empty or globally blocked swim availability reports a conflict', () => {
  for (const swim of [[], ['Monday']]) assert.throws(() => triathlon.buildTriathlonWeekScaffold({
    userParams: { raceType: '70.3', raceDate: '2027-06-20', maxHours: 8, restDay: 'Monday', sportAvailability: { swim } },
    weekMeta: { label: 'Week 1', phase: 'Base', startDate: '2027-01-04', deload: false },
  }), /available day/);
});

test('omitted availability preserves legacy scaffold', () => {
  const args = { userParams: { raceType: '70.3', raceDate: '2027-06-20', maxHours: 8 },
    weekMeta: { label: 'Week 1', phase: 'Base', startDate: '2027-01-04', deload: false } };
  assert.equal(JSON.stringify(triathlon.buildTriathlonWeekScaffold(args)), JSON.stringify(triathlon.buildTriathlonWeekScaffold({ ...args, userParams: { ...args.userParams, sportAvailability: undefined } })));
});

function metadata(count) {
  return Array.from({ length: count }, (_, i) => ({ label: `Week ${i + 1}`, startDate: iso(addWeeks(start, i)),
    phase: i >= count - 2 ? 'Taper' : i < count / 2 ? 'Base' : 'Build', deload: i > 0 && i < count - 2 && (i + 1) % 4 === 0 }));
}

test('running schedules pass quality and availability checks across 288 profiles without AI', () => {
  let cases = 0;
  for (const raceType of ['5K', '10K', 'Half Marathon', 'Marathon'])
  for (const experience of ['Beginner', 'Intermediate', 'Advanced'])
  for (const count of [1, 2, 16, 60])
  for (const maxHours of [2, 8, 30])
  for (const constrained of [false, true]) {
    const weekMeta = metadata(count);
    const params = { planType: 'running', raceType, experience, maxHours, raceDate: iso(addDays(addWeeks(start, count - 1), 6)),
      restDay: 'Monday', unavailableDays: constrained ? ['Saturday', 'Sunday', 'Wednesday'] : [],
      preferredLongRunDay: constrained ? 'Friday' : 'Sunday', runPace: '7:00 / mi', paceUnit: 'mi' };
    const weeks = builder.buildRunningPlanScaffold({ userParams: params, weekMeta });
    const result = validator.validateGeneratedPlan({ plan: { planType: 'running', params, weeks }, expectedWeeks: count, userParams: params });
    assert.ok(result.ok, JSON.stringify({ raceType, experience, count, maxHours, constrained, result }));
    let prevVolume = 0;
    for (const week of weeks) {
      let volume = 0;
      for (const [date, sessions] of Object.entries(week.days)) {
        assert.ok(date <= params.raceDate || sessions.length === 0);
        for (const session of sessions) {
          if (session.type === 'race_day') continue;
          const day = new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' });
          assert.notEqual(day, params.restDay);
          assert.ok(!params.unavailableDays.includes(day));
          assert.ok(session.durationMinutes > 0 && session.durationMinutes <= 230);
          volume += session.durationMinutes;
        }
        assert.ok(sessions.length <= 1);
      }
      assert.ok(volume <= maxHours * 60);
      if (prevVolume > 0 && week.deload) assert.ok(volume <= prevVolume * 0.9);
      if (prevVolume > 0) assert.ok(volume <= Math.ceil(prevVolume * 1.08));
      prevVolume = volume;
    }
    assert.equal(weeks.at(-1).days[params.raceDate][0].type, 'race_day');
    cases++;
  }
  assert.equal(cases, 288);
});

test('half marathon uses half-marathon targets', () => {
  const result = targets.computeRunTargets({ userParams: { raceType: 'Half Marathon', maxHours: 8, raceDate: '2027-01-01' }, weekMeta: metadata(16)[0], weekIndex: 0 });
  assert.equal(result.raceFamily, 'half');
});

class AuthError extends Error {}
async function finalize({ agent, activities, coachingReview,metrics={},athleteContext, athleteNotes, planType = 'running', raceType, maxHours = 8, sportAvailability, secondaryEvent, twoADaysAllowed, persistError = null, unavailableDays = [], restDay = 'Monday', preferredLongRunDay = 'Sunday', raceDate = iso(addDays(addWeeks(start, 59), 6)) } = {}) {
  const calls = [];
  const query = {};
  for (const method of ['select', 'eq', 'gte', 'order', 'limit', 'range']) query[method] = () => query;
  query.abortSignal = async signal => {
    assert.ok(signal instanceof AbortSignal);
    if(activities)return {data:activities,error:null};
    // Optional Strava outage must not prevent plan creation.
    return { data: null, error: { message: 'History unavailable' } };
  };
  const route = await load('app/api/finalize-plan/route.ts', {
    ...(agent?{openai:{default:class {responses={create:agent}}}}:{}),
    'next/server': { NextResponse: { json: Response.json } },
    '@/lib/supabase/server': { AuthError, assertSameUser: () => {}, requireUser: async () => ({ id: 'athlete' }),
      createRouteSupabaseClient: async () => ({ from: () => query, rpc: async (name, args) => {
        calls.push({ name, args });
        return { data: persistError ? null : { plan_id: 'saved-plan', sessions_created: args.p_sessions.length }, error: persistError };
      } }),
    },
  });
  const response = await route.POST(new Request('https://traingpt.co/api/finalize-plan', { method: 'POST', body: JSON.stringify({
    clientUserId: 'athlete', coachingReview,...metrics,planType, raceType: raceType ?? (planType === 'running' ? 'Half Marathon' : 'Olympic'), raceDate,
    maxHours, experience: metrics.experience ?? 'Intermediate', restDay, unavailableDays, preferredLongRunDay, sportAvailability, secondaryEvent, twoADaysAllowed, athleteContext, athleteNotes,
  }) }));
  return { response, payload: await response.json(), calls };
}

function routeClock(t) {
  // Each route load has its own VM globals, independent of host mock timers.
  let now;
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const createContext = vm.createContext;
  t.mock.method(vm, 'createContext', globals => createContext({ ...globals, Date: Clock }));
  return instant => { now = Date.parse(instant); };
}

test('Sunday start preserves an elapsed opening week without moving work or skipping later validation', async t => {
  const setClock = routeClock(t);
  for (const constraints of [{restDay:'Sunday'}, {unavailableDays:['Sunday']},
    {planType:'triathlon',restDay:'Sunday',preferredLongRunDay:'Friday'}]) {
    const options = {raceDate:'2027-04-03',preferredLongRunDay:'Saturday',...constraints};
    setClock('2026-12-28T12:00:00Z');
    const full = await finalize(options);
    assert.equal(full.response.status,200,full.payload.error);
    setClock('2027-01-03T12:00:00Z');
    const result = await finalize(options);
    assert.equal(result.response.status,200,result.payload.error);
    const {p_plan:plan,p_sessions:rows} = result.calls[0].args;
    assert.equal(plan.weeks[0].startDate,'2026-12-28');
    assert.equal(Object.values(plan.weeks[0].days).flat().length,0);
    assert.deepEqual(result.payload.plan,JSON.parse(JSON.stringify(plan)));
    const meta = w => [w.label,w.startDate,w.phase,w.deload];
    assert.deepEqual(Array.from(plan.weeks,meta),full.payload.plan.weeks.map(meta));
    const workload = s => [s.date,s.sport,s.duration];
    const original = full.calls[0].args.p_sessions;
    assert.ok(original.length > rows.length);
    assert.deepEqual(Array.from(rows,workload),Array.from(original.filter(s=>s.date>'2027-01-03'),workload));
    const opening = {eligibleFrom:'2027-01-03',beforeTrim:full.payload.plan.weeks[0].days};
    const check = (context, weeks=plan.weeks) => validator.validateGeneratedPlan({
      plan:{...plan,weeks},userParams:plan.params,expectedWeeks:14,opening:context,
    });
    assert.ok(check(opening).ok);
    assert.equal(check(opening).score,result.payload.validationScore);
    assert.equal(check().stats.emptyWeeks,1);
    assert.equal(check({...opening,beforeTrim:plan.weeks[0].days}).stats.emptyWeeks,1);
    assert.equal(check({...opening,beforeTrim:{...opening.beforeTrim,'2027-01-03':[{title:'Run',durationMinutes:30}]}}).stats.emptyWeeks,1);
    assert.equal(check({...opening,eligibleFrom:'2027-01-04'}).stats.emptyWeeks,1);
    assert.equal(check({...opening,beforeTrim:{...opening.beforeTrim,bad:[{title:'Run'}]}}).stats.emptyWeeks,1);
    const empty = w => ({...w,days:Object.fromEntries(Object.keys(w.days).map(d=>[d,[]]))});
    assert.equal(check(opening,plan.weeks.map((w,i)=>i===1?empty(w):w)).stats.emptyWeeks,1);
    assert.ok(check(opening,plan.weeks.map(empty)).errors.includes('Plan produced zero training sessions.'));
  }
});

test('Sunday keeps current training and a future race; same-day race still fails assessment', async t => {
  routeClock(t)('2027-01-03T12:00:00Z');
  const today = await finalize({raceDate:'2027-01-03'});
  assert.equal(today.response.status,422);
  assert.equal(today.payload.code,'REVIEW_REQUIRED');
  assert.equal(today.calls.length,0);
  const result = await finalize({raceDate:'2027-04-04'});
  assert.equal(result.response.status,200,result.payload.error);
  const rows = result.calls[0].args.p_sessions;
  assert.ok(rows.some(s=>s.date==='2027-01-03' && s.duration>0));
  assert.ok(rows.some(s=>s.date==='2027-04-04' && s.raw.type==='race_day'));
  assert.ok(rows.every(s=>s.date>='2027-01-03'));
});

test('V2 long-course capacity distinguishes missing minutes, confirmed zero and shared history', async t => {
  routeClock(t)('2027-01-01T12:00:00Z');
  const block = {focus:'balanced',objective:'Build durability'};
  const reviews = [];
  let designs = 0;
  const agent = async request => {
    if (request.instructions.includes('Independently')) {
      reviews.push(JSON.parse(request.input).calendar);
      return {output_text:JSON.stringify({approved:true,summary:'Checked'})};
    }
    designs++;
    return {output_text:JSON.stringify({base:block,build:block,peak:block,assessment:'Returning',reason:'Rebuild',pace:'standard'})};
  };
  const activities = [1,8,15,22].map(days => ({sport_type:'Swim',moving_time:3600,
    start_date:new Date(Date.parse('2027-01-01T12:00:00Z')-days*86400000).toISOString()}));
  const generate = (minutes,metrics={},levels={}) => finalize({
    agent,activities,planType:'triathlon',raceType:'Half Ironman (70.3)',raceDate:'2027-04-03',
    maxHours:8,twoADaysAllowed:true,metrics:{engine:'v2',experience:'Intermediate',useStravaHistory:false,...metrics},
    coachingReview:{safety:'clear',minutes,levels,longest:{}},
  });
  const stale = {acceptConstrainedPlanToken:'stale-offer'};
  for (const metrics of [{},stale]) {
    const blank = await generate({},metrics);
    assert.equal(blank.response.status,200,blank.payload.error);
    assert.equal(blank.payload.code,undefined);
    assert.equal(blank.calls.length,1);
    const saved = blank.calls[0].args.p_plan;
    assert.equal(saved.params.raceDate,'2027-04-03');
    assert.deepEqual(JSON.parse(JSON.stringify(saved.params.assessment.sources)),{swim:'unknown',bike:'unknown',run:'unknown'});
    assert.ok(['swim','bike','run'].every(s => saved.params.assessment.baseline[s] == null));
    assert.equal(saved.metadata.paths.bike.basis,'unknown');
    assert.ok(saved.metadata.paths.bike.weekly >= 60);
    assert.ok(saved.metadata.paths.run.weekly >= 60);
    assert.ok(blank.calls[0].args.p_sessions.some(s => s.title === 'Long Ride' && s.duration > 30));
    assert.ok(!saved.params.bikeFtp && !saved.params.runPace && !saved.params.swimPace);
    assert.deepEqual(blank.payload.plan,JSON.parse(JSON.stringify(saved)));
    assert.equal(blank.payload.constrainedPlanToken,undefined);
  }
  const minutes = {bike:'150',run:'105',swim:''};
  const partial = await generate(minutes,stale);
  assert.equal(partial.response.status,200,partial.payload.error);
  assert.equal(partial.calls[0].args.p_plan.params.assessment.sources.swim,'unknown');
  assert.equal(partial.calls[0].args.p_plan.params.assessment.sources.bike,'athlete');
  assert.notEqual(partial.payload.code,'BASELINE_REQUIRED');
  for (const metrics of [{},stale]) {
    const zero = await generate({swim:'0',bike:'0',run:'0'},metrics);
    assert.equal(zero.response.status,200,zero.payload.error);
    assert.equal(zero.calls.length,1);
    assert.ok(zero.payload.projectedWeeks > 14);
    assert.match(zero.payload.readinessWarnings.join(' '),/not a race-ready promise/);
    assert.equal(zero.payload.constrainedPlanToken,undefined);
    assert.equal(zero.calls[0].args.p_plan.params.raceDate,'2027-04-03');
    assert.equal(zero.calls[0].args.p_plan.metadata.paths.bike.basis,'introductory');
    assert.equal(zero.calls[0].args.p_plan.params.assessment.baseline.bike,0);
    assert.deepEqual(zero.payload.plan,JSON.parse(JSON.stringify(zero.calls[0].args.p_plan)));
  }
  const reviewedBeforeSupported = reviews.length;
  const supported = await generate(minutes,{useStravaHistory:true},{bike:'returning',run:'returning'});
  assert.equal(supported.response.status,200,supported.payload.error);
  assert.equal(reviews.length,reviewedBeforeSupported+1);
  assert.equal(supported.calls.length,1);
  const {p_plan,p_sessions} = supported.calls[0].args;
  assert.equal(p_plan.params.assessment.sources.swim,'recent activity');
  assert.equal(p_plan.params.assessment.sources.bike,'athlete');
  assert.deepEqual(supported.payload.plan,JSON.parse(JSON.stringify(p_plan)));
  assert.deepEqual(reviews.at(-1).flatMap(w=>w.workouts.map(s=>s.slice(0,3))),
    Array.from(p_sessions,s=>[s.date,s.raw.title,s.duration]));
  const limited = {bike:'0',run:'60',swim:'60'};
  const returning = {bike:'returning',run:'returning'};
  const offer = await generate(limited,{},returning);
  assert.equal(offer.response.status,200,offer.payload.error);
  assert.ok(offer.payload.constrainedPlanToken,offer.payload.error);
  assert.equal(offer.calls.length,1);
  assert.notEqual(offer.calls[0].args.p_plan.metadata.constrainedPlan?.accepted,true);
  const acceptance = {acceptConstrainedPlanToken:offer.payload.constrainedPlanToken};
  const missing = await generate({},acceptance);
  assert.equal(missing.response.status,200,missing.payload.error);
  assert.equal(missing.calls.length,1);
  assert.notEqual(missing.calls[0].args.p_plan.metadata.constrainedPlan?.accepted,true);
  const reviewedBeforeAccepted = reviews.length;
  const accepted = await generate(limited,acceptance,returning);
  assert.equal(accepted.response.status,200,accepted.payload.error);
  assert.equal(reviews.length,reviewedBeforeAccepted+1);
  assert.equal(accepted.calls.length,1);
  assert.equal(accepted.calls[0].args.p_plan.metadata.constrainedPlan.accepted,true);
});

test('midweek finalize reviews and saves only the remaining calendar without redistributing elapsed work', async t => {
  const setClock = routeClock(t);
  const block = {focus:'balanced',objective:'Build durability'};
  let approved = true;
  let reviewed;
  const agent = async request => {
    if (request.instructions.includes('Independently')) {
      reviewed = JSON.parse(request.input).calendar;
      return {output_text:JSON.stringify({approved,summary:'Check opening load'})};
    }
    return {output_text:JSON.stringify({base:block,build:block,peak:block,assessment:'Returning',reason:'Rebuild',pace:'standard'})};
  };
  for (const planType of ['running','triathlon']) {
    const options = {planType, raceDate:'2027-04-03', maxHours:9, ...(planType === 'triathlon' ? {
      agent, raceType:'Half Ironman (70.3)', metrics:{engine:'v2',useStravaHistory:false},
      coachingReview:{safety:'clear',minutes:{bike:'180',run:'120',swim:'60'},longest:{bike:'90',run:'55'}},
    } : {})};
    setClock('2026-12-28T12:00:00Z');
    const monday = await finalize(options);
    assert.equal(monday.response.status,200,monday.payload.error);
    const full = monday.calls[0].args.p_sessions;
    const remaining = full.filter(s => s.date >= '2027-01-01');
    assert.ok(remaining.length < full.length);
    setClock('2027-01-01T12:00:00Z');
    const result = await finalize(options);
    assert.equal(result.response.status,200,result.payload.error);
    const {p_plan:plan,p_sessions:rows} = result.calls[0].args;
    assert.equal(plan.weeks[0].startDate,'2026-12-28');
    assert.ok(rows.every(s => s.date >= '2027-01-01'),planType);
    assert.ok(rows.some(s => s.date === options.raceDate));
    // Calibration labels depend on today; compare the scheduled workload.
    const signature = s => [s.date,s.sport,s.duration];
    assert.deepEqual(Array.from(rows,signature),Array.from(remaining,signature));
    assert.deepEqual(result.payload.plan,JSON.parse(JSON.stringify(plan)));
    assert.equal(result.payload.sessionsCreated,rows.length);
    const calendar = plan.weeks.flatMap(w => Object.entries(w.days));
    assert.deepEqual(Object.fromEntries(calendar),{...plan.days});
    assert.ok(calendar.every(([date,slots]) => date >= '2027-01-01' || !slots.length));
    const planned = Array.from(calendar).flatMap(([date,slots]) =>
      Array.from(slots,s => [date,s.title,s.durationMinutes ?? null]));
    assert.deepEqual(Array.from(rows,s => [s.date,s.raw.title,s.duration]),planned);
    const checked = validator.validateGeneratedPlan({plan,expectedWeeks:14,userParams:plan.params});
    assert.ok(checked.ok);
    assert.equal(result.payload.validationScore,checked.score);
    console.log(planType,'midweek rows',rows.length,'elapsed removed',full.length-rows.length,'score',checked.score);
    if (planType === 'triathlon') {
      const workouts = reviewed.flatMap(w => w.workouts.map(s => s.slice(0,3)));
      assert.deepEqual(workouts,planned);
      approved = false;
      const veto = await finalize(options);
      assert.equal(veto.response.status,422);
      assert.equal(veto.payload.code,'COACH_REVIEW');
      assert.match(veto.payload.error,/opening load/i);
      assert.equal(veto.calls.length,0);
    }
  }
});

test('mixed review objections block and unknown openings stay inside a one-hour budget', async () => {
  const { reviewDisposition, paths, athleteRecord } = await load('utils/coachV2.ts');
  const { deliveredLoad } = await load('utils/constrainedPlan.ts');
  assert.equal(reviewDisposition('Short timeline and this best-effort plan exceeds the confirmed weekly budget.'), 'block');
  assert.equal(reviewDisposition('Best-effort plan puts the long run on the selected rest day.'), 'block');
  assert.equal(reviewDisposition('Opening weekend stacks bike and run despite no recorded training. Clarify recent unrecorded training.'), 'keep');
  const blank = paths({ planType: 'triathlon', raceType: 'Half Ironman (70.3)', maxHours: 1, experience: '', assessment: { baseline: {}, sources: {}, levels: {} } }, athleteRecord([], Date.parse('2027-01-04')));
  const advanced = paths({ planType: 'triathlon', raceType: 'Half Ironman (70.3)', maxHours: 8, experience: 'Advanced', assessment: { baseline: { bike: 180 }, sources: { bike: 'athlete' }, levels: { bike: 'regular' } } }, athleteRecord([], Date.parse('2027-01-04')), { bike: '90' });
  const unknown = Object.values(blank).reduce((sum, path) => sum + path.weekly, 0);
  assert.ok(unknown <= 60, JSON.stringify(blank));
  assert.equal(advanced.bike.basis, 'confirmed');
  assert.equal(advanced.bike.start, 90);
  assert.equal(deliveredLoad([{ date: '2027-01-10', duration: 600, raw: { type: 'race_day' } }], ['2027-04-11'], '2027-01-04', 300).over, true);
  assert.equal(deliveredLoad([{ date: '2027-04-11', duration: 600, raw: { type: 'race_day' } }], ['2027-04-11'], '2027-01-04', 300).over, false);
  assert.equal(deliveredLoad([{ date: '2027-01-10', duration: '600' }], ['2027-04-11'], '2027-01-04', 300).invalid, true);
});

test('optional Strava outage saves a manual plan without claiming calibration', async () => {
  const block = {focus:'balanced',objective:'Build durability'};
  const agent = async request => ({output_text:JSON.stringify(request.instructions.includes('Independently')
    ? {approved:true,summary:'Checked'} : {base:block,build:block,peak:block,assessment:'Manual',reason:'Sync failed',pace:'standard'})});
  const result = await finalize({agent,planType:'triathlon',raceType:'Olympic',raceDate:iso(addDays(addWeeks(start,15),6)),
    metrics:{engine:'v2',useStravaHistory:true},coachingReview:{safety:'clear',minutes:{swim:'40',bike:'120',run:'60'},longest:{}}});
  assert.equal(result.response.status,200,result.payload.error);
  assert.equal(result.calls.length,1);
  assert.equal(result.payload.stravaCalibrated,false);
  assert.match(result.payload.historyWarning,/not Strava-calibrated/);
  assert.equal(result.calls[0].args.p_plan.metadata.stravaCalibrated,false);
});

test('60-week running plan saves atomically with no AI key and failed Strava lookup', async () => {
  const { response, payload, calls } = await finalize();
  assert.equal(response.status, 200);
  assert.equal(payload.totalWeeks, 60);
  assert.equal(payload.enrichmentPending, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'replace_plan_and_sessions');
  assert.ok(calls[0].args.p_sessions.length > 200);
});

test('triathlon schedule still saves without an AI key', async () => {
  const { response, payload } = await finalize({ planType: 'triathlon', raceDate: iso(addDays(addWeeks(start, 15), 6)) });
  assert.equal(response.status, 200);
  assert.equal(payload.enrichmentPending, true);
});

test('availability persists through finalize validation, repair and atomic session conversion', async () => {
  const sportAvailability = { swim: ['Wednesday', 'Thursday'], bike: ['Tuesday', 'Thursday', 'Saturday'], run: ['Tuesday', 'Wednesday', 'Friday', 'Sunday'] };
  const result = await finalize({ planType: 'triathlon', raceType: 'Half Ironman (70.3)', maxHours: 10, twoADaysAllowed: true,
    raceDate: iso(addDays(addWeeks(start, 15), 6)), sportAvailability });
  assert.equal(result.response.status, 200, JSON.stringify(result.payload));
  const saved = result.calls[0].args;
  assert.equal(JSON.stringify(saved.p_plan.params.sportAvailability), JSON.stringify(sportAvailability));
  for (const session of saved.p_sessions.filter(s => s.sport === 'swim')) {
    const day = new Date(session.date+'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    assert.ok(sportAvailability.swim.includes(day));
  }
});

test('70.3 plus marathon saves one plan with both race entries, including a later secondary horizon', async () => {
  for (const secondaryIndex of [7, 25]) {
    const raceDate = iso(addDays(addWeeks(start, 15), 6));
    const secondaryEvent = { raceType: 'Marathon', raceDate: iso(addDays(addWeeks(start, secondaryIndex), 6)) };
    const result = await finalize({ planType: 'triathlon', raceType: 'Half Ironman (70.3)', raceDate, secondaryEvent, maxHours: 10, twoADaysAllowed: true });
    assert.equal(result.response.status, 200, JSON.stringify(result.payload));
    assert.equal(result.calls.length, 1);
    const saved = result.calls[0].args;
    assert.ok(saved.p_plan.weeks.some(w => w.days[secondaryEvent.raceDate]?.some(s => s.type === 'race_day')));
    assert.ok(saved.p_plan.weeks.some(w => w.days[raceDate]?.some(s => s.type === 'race_day')));
    assert.equal(saved.p_plan.weeks.length, Math.max(16, secondaryIndex+1));
  }
});

test('early completed next-week session is protected from adaptation reductions', () => {
  const nextWeek = { days: { '2027-01-14': [{ sport: 'run', title: 'Long Run', priority: 'anchor', durationMinutes: 80 }] } };
  const result = adaptation.adaptNextWeek({ nextWeek, inputs: { plannedCount: 5, completedCount: 1, complianceRatio: 0.2, missedAnchors: [{ title: 'Long Run', durationMinutes: 60 }],
    nextWeekIsRaceWeek: false, nextWeekDeload: false, completedNextWeekSessions: [{ date: '2027-01-14', title: 'Long Run' }] } });
  assert.equal(result.week.days['2027-01-14'][0].durationMinutes, 80);
  assert.equal(result.changes.length, 0);
});

test('persisted 16-week triathlon durations survive finalization, repair and session conversion', async () => {
  for (const maxHours of [8, 10]) for (const secondary of [false, true]) {
    const raceDate = iso(addDays(addWeeks(start, 15), 6));
    const secondaryEvent = secondary ? { raceType: 'Marathon', raceDate: iso(addDays(addWeeks(start, 23), 6)) } : undefined;
    const result = await finalize({ planType: 'triathlon', raceType: 'Half Ironman (70.3)', raceDate, secondaryEvent, maxHours });
    assert.equal(result.response.status, 200, JSON.stringify(result.payload));
    const saved = result.calls[0].args;
    assert.equal(saved.p_plan.metadata.timeBudgetAdjustedWeeks, 0);
    let previousVolume = 0, previousRide = 0, previousRun = 0;
    for (const week of saved.p_plan.weeks.slice(0, 14)) {
      const items = Object.values(week.days).flat();
      const volume = items.reduce((sum, item) => sum + (item.durationMinutes ?? 0), 0);
      assert.ok(volume <= maxHours * 60);
      const dates = new Set(Object.keys(week.days));
      const persisted = saved.p_sessions.filter(session => dates.has(session.date));
      assert.equal(persisted.reduce((sum, session) => sum + (session.duration ?? 0), 0), volume, 'Persistence must preserve final training minutes');
      if (week.deload) continue;
      const ride = items.find(item => item.type === 'long_ride').durationMinutes;
      const run = items.find(item => item.type === 'long_run').durationMinutes;
      assert.ok(volume >= previousVolume * .95, `${maxHours}h secondary=${secondary}: ${week.label} collapsed`);
      assert.ok(ride >= previousRide && run >= previousRun, `${week.label}: anchor collapsed`);
      previousVolume = volume; previousRide = ride; previousRun = run;
    }
    assert.ok(previousRide >= 165 && previousRun >= 90);
  }
});

test('blocked preferred long-run day uses an available day without quality rejection', async () => {
  const { response, payload } = await finalize({ unavailableDays: ['Sunday'] });
  assert.equal(response.status, 200);
  assert.equal(payload.validationScore >= 70, true);
});

test('all days blocked is actionable input validation and never overwrites a plan', async () => {
  const { response, calls } = await finalize({ unavailableDays: ['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] });
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test('failed atomic save is not reported as success or retried destructively', async () => {
  const { response, payload, calls } = await finalize({ persistError: { message: 'Database unavailable' } });
  assert.equal(response.status, 500);
  assert.equal(payload.ok, false);
  assert.equal(calls.length, 1);
  assert.match(payload.error, /previous plan is still intact/i);
});

test('confirmed comments and interpretation round-trip through atomic persistence', async () => {
  const athleteNotes = 'I can only swim Wednesday and Thursday. I prefer my long run Sunday.';
  const athleteContext = { version: 1, sourceNotes: athleteNotes, confirmedAt: '2026-09-30T12:00:00Z', context: { sportAvailability: { swim: ['Wednesday', 'Thursday'] }, preferredLongRunDay: 'Sunday' } };
  const { response, calls } = await finalize({ planType: 'triathlon', raceDate: iso(addDays(addWeeks(start, 15), 6)), athleteNotes, athleteContext });
  assert.equal(response.status, 200);
  const plan = calls[0].args.p_plan;
  assert.equal(plan.params.athleteNotes, athleteNotes);
  assert.deepEqual(JSON.parse(JSON.stringify(plan.params.athleteContext)), athleteContext);
  for (const week of plan.weeks) for (const [date, sessions] of Object.entries(week.days)) for (const session of sessions) {
    if (session.sport === 'swim') assert.ok(['Wednesday', 'Thursday'].includes(new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' })));
  }
});

test('customer 70.3 plus later marathon honors confirmed Wed/Thu swims and one weekly budget', async () => {
  const athleteNotes = 'I can only swim Wednesday and Thursday. I sometimes move workouts. I am also doing a marathon later.';
  const athleteContext = { version: 1, sourceNotes: athleteNotes, confirmedAt: '2026-09-30T12:00:00Z', context: { sportAvailability: { swim: ['Wednesday', 'Thursday'] } } };
  const secondaryEvent = { raceType: 'Marathon', raceDate: iso(addDays(addWeeks(start, 23), 6)) };
  const { response, calls, payload } = await finalize({ planType: 'triathlon', raceType: 'Half Ironman (70.3)', maxHours: 10, raceDate: iso(addDays(addWeeks(start, 15), 6)), athleteNotes, athleteContext, secondaryEvent, twoADaysAllowed: true });
  assert.equal(response.status, 200, JSON.stringify(payload)); assert.equal(calls.length, 1);
  const plan = calls[0].args.p_plan;
  assert.equal(plan.params.secondaryEvent.raceDate, secondaryEvent.raceDate);
  for (const week of plan.weeks) {
    let minutes = 0;
    for (const [date, items] of Object.entries(week.days)) for (const s of items) {
      if (s.sport === 'swim') assert.ok(['Wednesday', 'Thursday'].includes(new Date(date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' })));
      if (s.type !== 'race_day') minutes += s.durationMinutes ?? 0;
    }
    assert.ok(minutes <= 600, `${week.label}: ${minutes} minutes`);
  }
  assert.ok(plan.weeks.some(w => w.days[secondaryEvent.raceDate]?.some(s => s.type === 'race_day')));
});

test('context conflict returns 422 before the atomic save and protects the old plan', async () => {
  const athleteNotes = 'I can only swim Thursday. Thursday is my rest day.';
  const athleteContext = { version: 1, sourceNotes: athleteNotes, confirmedAt: '2026-09-30T12:00:00Z', context: { sportAvailability: { swim: ['Thursday'] }, restDay: 'Thursday' } };
  const { response, payload, calls } = await finalize({ planType: 'triathlon', athleteNotes, athleteContext });
  assert.equal(response.status, 422);
  assert.equal(payload.code, 'ATHLETE_CONTEXT_CONFLICT');
  assert.match(payload.error, /Thursday.*rest day/);
  assert.equal(calls.length, 0);
});

async function legacyGenerator(create) {
  const scaffold = { ...metadata(1)[0], days: {} };
  const mod = await load('utils/generate-week.ts', {
    openai: { default: class { chat = { completions: { create } }; } },
    '@/lib/coachPrompt': { COACH_SYSTEM_PROMPT: '' },
    '@/lib/runningPrompt': { RUNNING_SYSTEM_PROMPT: '' },
    './buildCoachPrompt': { buildCoachPrompt: () => '' },
    './buildRunningPrompt': { buildRunningPrompt: () => '' },
    './buildTriathlonScaffold': { buildTriathlonWeekScaffold: () => scaffold, applyTriathlonScaffold: ({ scaffold }) => scaffold },
  });
  return { mod, scaffold };
}

test('remaining AI calls use cancellation and disable hidden SDK retries', async () => {
  let options;
  const { mod, scaffold } = await legacyGenerator(async (_, opts) => { options = opts; throw new Error('Provider unavailable'); });
  const result = await mod.generateWeek({ weekMeta: metadata(1)[0], userParams: { raceType: 'Olympic', maxHours: 8 }, deadlineMs: Date.now() + 5000 });
  assert.equal(result, scaffold);
  assert.equal(options.maxRetries, 0);
  assert.ok(options.timeout > 0 && options.timeout <= 4000);
  assert.ok(options.signal instanceof AbortSignal);
});

test('expired AI deadline returns scaffold without starting a model request', async () => {
  let calls = 0;
  const { mod, scaffold } = await legacyGenerator(async () => { calls++; });
  const result = await mod.generateWeek({ weekMeta: metadata(1)[0], userParams: { raceType: 'Olympic', maxHours: 8 }, deadlineMs: Date.now() - 1 });
  assert.equal(result, scaffold);
  assert.equal(calls, 0);
});

test('running enrichment can fail without losing the already-saved schedule', async () => {
  let writes = 0;
  const plan = { planType: 'running', params: { raceType: 'Half Marathon', maxHours: 8 }, weeks: [{ ...metadata(1)[0], days: {} }] };
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { id: 'saved-plan', plan } }),
    update: () => { writes++; throw new Error('Unexpected write'); } };
  const mod = await load('app/api/enrich-week/route.ts', {
    openai: { default: class {} },
    'next/server': { NextResponse: { json: Response.json } },
    '@/lib/supabase/server': { AuthError, assertSameUser: () => {}, requireUser: async () => ({ id: 'athlete' }),
      createRouteSupabaseClient: async () => ({ from: () => query }) },
  });
  const response = await mod.POST(new Request('https://traingpt.co/api/enrich-week', { method: 'POST',
    body: JSON.stringify({ planId: 'saved-plan', weekIndex: 0, clientUserId: 'athlete' }) }));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.kept, 'scaffold');
  assert.equal(result.enrichedCount, 0);
  assert.equal(writes, 0);
});

test('phase two holds unresolved restrictions before a plan can be replaced',async()=>{
 for(const [coachingReview,athleteNotes] of [[{safety:'pending'},''],[{safety:'hold'},''],[{safety:'clear'},'No running until cleared.'],[undefined,'My doctor told me to stop.']]){
   const {response,calls}=await finalize({coachingReview,athleteNotes});
   assert.equal(response.status,422);
   assert.equal(calls.length,0);
 }
});
test('reviewed volume and measured targets survive the real route and conversion',async()=>{
 const {response,calls,payload}=await finalize({planType:'triathlon',raceDate:iso(addDays(addWeeks(start,19),6)),
 coachingReview:{safety:'clear',power:true,levels:{swim:'returning',bike:'regular',run:'regular'},minutes:{swim:'30',bike:'120',run:'75'}},
 metrics:{bikeFTP:240,runPace:'4:45 / km',paceUnit:'mi',swimPace:'1:38 / 100m'}});
 assert.equal(response.status,200,JSON.stringify(payload.error));
 const {p_plan:plan,p_sessions:rows}=calls[0].args;
 assert.equal(plan.params.paceUnit,'km');
 assert.equal(plan.params.assessment.baseline.run,75);
 assert.equal(plan.params.assessment.sources.bike,'athlete');
 assert.equal(plan.params.assessment.targets.bike,240);
 assert.ok(rows.some(s=>/5:32\/km/.test(s.details)));
 assert.ok(rows.some(s=>/156-180W/.test(s.details)));
 assert.ok(rows.some(s=>/1:38/.test(s.details)));
 assert.ok(plan.metadata.adjustments.length);
});
test('a heart-rate number is never a reviewed pace',async()=>{
 const {response,calls}=await finalize({coachingReview:{safety:'clear'},metrics:{runPace:'171'}});
 assert.equal(response.status,400);
 assert.equal(calls.length,0);
});

test('manual plan uses recent observations without inventing thresholds',async()=>{
 const now=Date.now();
 const activities=[1,4,6,9].flatMap(days=>['Run','Ride','Swim'].map(sport_type=>({
  start_date:new Date(now-days*86400000).toISOString(),sport_type,
  moving_time:1800,distance:sport_type==='Run'?5000:sport_type==='Swim'?1500:15000,average_watts:180
 })));
 const settings={activities,coachingReview:{safety:'clear'},metrics:{paceUnit:'km',useStravaHistory:true},planType:'triathlon',raceDate:iso(addDays(addWeeks(start,19),6))};
 const {calls,payload}=await finalize(settings);
 assert.ok(calls.length,JSON.stringify(payload.error));
 const {p_sessions:rows,p_plan:plan}=calls[0].args;
 for(const text of ['6:00/km','180 W','2:00/100m'])assert.ok(rows.some(s=>s.details?.includes('Recent Strava reference '+text)),text);
 assert.ok(!plan.params.bikeFtp&&!plan.params.runPace&&!plan.params.swimPace);
 for(const options of [{activities:activities.slice(0,6)},{metrics:{...settings.metrics,useStravaHistory:false}},{activities:activities.map(a=>({...a,start_date:'2020-01-01'}))}]){
  const result=await finalize({...settings,...options});
  assert.ok(!result.calls[0].args.p_sessions.some(s=>s.details?.includes('Recent Strava reference')));
 }
});
test('background rewrites retain pace, watts, and CSS',async()=>{
 const {retainTarget}=await load('utils/sessionTargets.ts');
 for(const target of ['156-180W','5:32/km','1:38 / 100m','8:00–8:40/mi']){
  const text=retainTarget('Workout: easy\nIntensity: RPE 3\nCoach note: smooth',target);
  assert.ok(text.includes(target)&&!text.includes('RPE')&&text.includes('smooth'));
 }
});

test('manual running tempo has steady pace in athlete units even without Strava',async()=>{
 const {calls}=await finalize({coachingReview:{safety:'clear'},metrics:{runPace:'7:00 / mi',paceUnit:'mi'},raceDate:iso(addDays(addWeeks(start,19),6))});
 assert.ok(calls[0].args.p_sessions.some(s=>s.details?.includes('7:35–8:05/mi during steady work only')));
});

test('weekly volume cannot justify a first long session longer than observed history',async()=>{
 const now=Date.now();
 const activities=[1,3,5,8,10,12,15,17,19,22,24,26].map(days=>({
  start_date:new Date(now-days*86400000).toISOString(),sport_type:'Run',moving_time:1800,distance:5000
 }));
 const result=await finalize({activities,metrics:{useStravaHistory:true},coachingReview:{safety:'clear',minutes:{run:'210'}},planType:'triathlon',raceDate:iso(addDays(addWeeks(start,19),6))});
 const first=result.calls[0].args.p_sessions.find(s=>s.title==='Long Run');
 assert.ok(first && first.duration<=30,JSON.stringify(first));
 assert.doesNotMatch(first.details,/60min/);
  const sparse=await finalize({activities:activities.slice(0,1),metrics:{useStravaHistory:true},coachingReview:{safety:'clear',minutes:{run:'210'}},planType:'triathlon',raceDate:iso(addDays(addWeeks(start,19),6))});
  const sparseLong=sparse.calls[0].args.p_sessions.find(s=>s.title==='Long Run');
  assert.ok(sparseLong&&sparseLong.duration>30,JSON.stringify(sparseLong));
  const confirmed=await finalize({activities,metrics:{useStravaHistory:true},coachingReview:{safety:'clear',minutes:{run:'210'},longest:{run:'50'}},planType:'triathlon',raceDate:iso(addDays(addWeeks(start,19),6))});
  const confirmedLong=confirmed.calls[0].args.p_sessions.find(s=>s.title==='Long Run');
  assert.ok(confirmedLong&&confirmedLong.duration>30&&confirmedLong.duration<=50,JSON.stringify(confirmedLong));
});

test('14-week intermediate 70.3 distinguishes unknown, limited and supported return volumes',async()=>{
 const options={planType:'triathlon',raceType:'Half Ironman (70.3)',maxHours:9,raceDate:iso(addDays(addWeeks(start,13),6)),
 activities:[{sport_type:'Ride',moving_time:3600,start_date:iso(addDays(new Date(),-1))}]};
 const generate=minutes=>finalize({...options,coachingReview:{safety:'clear',levels:{bike:'returning',run:'returning'},minutes}});
 const missing=await generate({});
 assert.equal(missing.response.status,200,missing.payload.error);
 assert.equal(missing.calls.length,1);
 const limited=await generate({bike:'30',run:'20'});
 assert.equal(limited.response.status,200,limited.payload.error);
 assert.ok(/Long Ride peaks at/.test(limited.payload.readinessWarnings.join(' ')));
 assert.equal(limited.calls.length,1);
 const supported=await generate({bike:'150',run:'105'});
 assert.equal(supported.response.status,200,supported.payload.error);
 assert.ok(supported.calls[0].args.p_sessions.some(s=>s.title==='Long Ride'&&s.duration>=150));
});

test('V2 builds a 14 week return from confirmed capacity and independently checks saved durations',async t=>{
 const monday = new Date('2027-01-04T12:00:00Z');
 routeClock(t)(monday.toISOString());
 const seen=[];
 let approved=true;
 const block={focus:'balanced',objective:'Build durability'};
 const agent=async request=>{
  seen.push(JSON.parse(request.input));
  return {output_text:JSON.stringify(request.instructions.includes('Independently')?{approved,summary:'Check recent loads'}:{base:block,build:block,peak:block,assessment:'Returning',reason:'Recent break',pace:'standard'})};
 };
 const options={agent,metrics:{engine:'v2',useStravaHistory:true},activities:[10,200,300,430].map(age=>({sport_type:'Ride',moving_time:age===10?3600:10800,start_date:iso(addDays(monday,-age))})),planType:'triathlon',maxHours:9,raceType:'Half Ironman (70.3)',raceDate:iso(addDays(addWeeks(monday,13),6)),coachingReview:{safety:'clear',levels:{run:'returning',bike:'returning'},minutes:{bike:'120',run:'90',swim:'60'},longest:{bike:'60',run:'35'}}};
 const result=await finalize(options);
 assert.equal(result.response.status,200,result.payload.error);
 assert.equal(seen[0].record.bike.lifetime.sessions,4);
 assert.equal(seen[0].record.bike.month.sessions,1);
 assert.equal(seen[1].calendar.length,14);
 const saved=result.calls[0].args;
 const rides=saved.p_sessions.filter(s=>s.title==='Long Ride').map(s=>s.duration);
 console.log('V2 ride minutes',rides.join(','));
 assert.equal(rides[0],60);
 assert.ok(Math.max(...rides)>=150);
 assert.equal(saved.p_plan.metadata.source,'coach-v2');
 approved=false;
 const veto=await finalize(options);
 assert.equal(veto.response.status,200,veto.payload.error);
 assert.equal(veto.calls.length,1);
  assert.equal(veto.payload.plan.metadata.review.independentApproval,false);
  assert.match(veto.payload.reviewWarning,/recent load/i);
  assert.deepEqual(veto.payload.plan,JSON.parse(JSON.stringify(veto.calls[0].args.p_plan)));
});

test('V2 retrieves prior training by sport and date without treating old form as current',async()=>{
 const {athleteRecord,inspectHistory,paths,design}=await load('utils/coachV2.ts',{openai:{default:class {responses={create:async request=>{
 if(request.tools)return {output:[{type:'function_call',name:'inspect_training',arguments:JSON.stringify({sport:'bike',from:'2024-01-01',to:'2024-01-31'})}]};
 const data=JSON.parse(request.input);
 assert.equal(data.observations[0].observations.length,1);
 const block={focus:'balanced',objective:'Easy consistency'};
 return {output_text:JSON.stringify({pace:'gentle',assessment:'Recent break',reason:'Rebuild',base:block,build:block,peak:block})};
 }}}}});
 const rows=[{sport_type:'Ride',moving_time:10800,start_date:'2024-01-04'},{sport_type:'Run',moving_time:2500,distance:10010,start_date:'2024-01-06'}];
 const record=athleteRecord(rows,Date.parse('2026-12-27'));
 assert.equal(record.bike.month.sessions,0);
 assert.equal(record.bike.lifetime.longest,180);
 assert.equal(record.recordedRuns[0].seconds,2500);
 assert.ok(inspectHistory(rows,'bike','2024-01-01','2026-01-01').error);
 const params={raceType:'Half Ironman (70.3)',experience:'Intermediate',maxHours:9,assessment:{baseline:{bike:90},levels:{bike:'returning'}}};
 const route=paths(params,record,{bike:'55'});
 assert.equal(route.bike.start,55);
 assert.equal((await design(params,record,route,14,[],rows)).pace,'gentle');
});

test('V2 Strava opt-out saves a deterministic plan when review is unavailable, without claiming approval',async()=>{
 const agent=async request=>{
  const input=JSON.parse(request.input);
  assert.equal(input.record.run.lifetime.sessions,0);
  if(input.calendar)throw Error('Unavailable');
  const block={focus:'balanced',objective:'Build durability'};
  return {output_text:JSON.stringify({base:block,build:block,peak:block,assessment:'Running',reason:'Build',pace:'standard'})};
 };
 const r=await finalize({agent,metrics:{engine:'v2',useStravaHistory:false},activities:[{sport_type:'Run',start_date:'2025-01-01',moving_time:3600}],raceDate:iso(addDays(addWeeks(start,15),6)),coachingReview:{safety:'clear',minutes:{run:'180'},longest:{run:'45'}}});
 assert.equal(r.response.status,200,r.payload.error);
 assert.match(r.payload.reviewWarning,/not independently approved/);
  assert.equal(r.payload.plan.metadata.review.approved,false);
  assert.equal(r.payload.plan.metadata.review.unavailable,true);
  assert.deepEqual(r.payload.plan,JSON.parse(JSON.stringify(r.calls[0].args.p_plan)));
 assert.equal(r.calls.length,1);
});

test('V2 recovers a failed history follow-up once and validates a structured replacement',async()=>{
  const seen=[];
  const agent=async request=>{
    seen.push(request);
    if(seen.length===1)return {output:[{type:'function_call',name:'inspect_training',arguments:JSON.stringify({sport:'bike',from:'2026-12-01',to:'2026-12-27'})}]};
    if(seen.length===2)return {status:'incomplete',output_text:'{'};
    const phase={focus:'bike',objective:'Build durability',emphasis:'normal'};
    return {output_text:JSON.stringify({base:phase,build:phase,peak:phase,pace:'gentle',reason:'Recent break',assessment:'Returning',progression:'foundation',goalReview:'Reassess',checkpoint:'Compare steady rides'})};
  };
  const {design}=await load('utils/coachV2.ts',{openai:{default:class {responses={create:agent}}}},{STRATEGY_MODEL:'primary',STRATEGY_FALLBACK_MODEL:'backup'});
  const result=await design({raceType:'Half Ironman (70.3)',maxHours:8},{},{},14,[],[{sport_type:'Ride',start_date:'2026-12-08',moving_time:1500}]);
  assert.equal(result.pace,'gentle');
  assert.deepEqual(seen.map(r=>r.model),['primary','primary','backup']);
  assert.ok(seen.every(r=>r.text.format.strict && r.store===false));
  assert.equal(seen[2].tools,undefined);
  assert.equal(JSON.parse(seen[2].input).athlete.hours,8);
  assert.equal(seen[1].input,seen[2].input);
});

test('V2 refuses invalid strategies without saving and never retries a refusal',async()=>{
  for(const [output,count] of [[{output_text:'{}'},2],[{output:[{type:'message',content:[{type:'refusal'}]}]},1]]){
    let attempts=0;
    const agent=async()=>{attempts++;return output};
    const r=await finalize({agent,metrics:{engine:'v2',useStravaHistory:false},raceDate:iso(addDays(addWeeks(start,15),6)),coachingReview:{safety:'clear',minutes:{run:'180'},longest:{run:'45'}}});
    assert.equal(r.response.status,503);
    assert.match(r.payload.error,/prepare a strategy/);
    assert.equal(attempts,count);
    assert.equal(r.calls.length,0);
  }
});

test('V2 protects the transition run from optional mileage without exceeding the weekly cap', async () => {
  const { progress } = await load('utils/coachV2.ts');
  for (const cap of [40, 48, 70]) {
    const run = (type, durationMinutes) => ({ type, sport: 'run', durationMinutes });
    const days = { Tue: [run('run_easy', 20)], Sat: [run('brick_run', 10)], Sun: [run('long_run', 40)] };
    progress([{ startDate: 'week', days }], { week: { run: { cap, limit: 40 } } });
    assert.equal(days.Sun[0].durationMinutes, 40);
    assert.equal(days.Sat[0]?.durationMinutes ?? 0, cap === 40 ? 0 : cap === 48 ? 8 : 10);
    assert.ok(Object.values(days).flat().reduce((n, s) => n + s.durationMinutes, 0) <= cap);
  }
});

test('V2 shows the actual race build gap before repeated missing brick warnings', async () => {
  const block = {focus:'balanced',objective:'Build durability'};
  const agent = async () => ({output_text:JSON.stringify({base:block,build:block,peak:block,assessment:'Returning',reason:'Recent break',pace:'standard'})});
  const r = await finalize({agent,metrics:{engine:'v2',useStravaHistory:false},planType:'triathlon',
    maxHours:12,twoADaysAllowed:false,raceType:'Half Ironman (70.3)',raceDate:iso(addDays(addWeeks(start,13),6)),
    coachingReview:{safety:'clear',levels:{run:'returning',bike:'returning'},minutes:{run:'0',bike:'0',swim:'60'}}});
  assert.equal(r.response.status,200,r.payload.error);
  assert.match(r.payload.readinessWarnings.join(' '),/Long Ride peaks at/);
  assert.equal(typeof r.payload.validationWarnings,'number');
  assert.equal(r.calls.length,1);
  assert.notEqual(r.payload.plan.metadata.review?.approved,true);
  assert.equal(r.payload.plan.metadata.review.independentApproval,false);
});

test('V2 return matrix checks race peaks, training time, swims and truthful projections', async () => {
  const block = {focus:'balanced',objective:'Build durability'};
  const agent = async request => ({output_text:JSON.stringify(request.instructions.includes('Independently')
    ? {approved:true,summary:'Checked'} : {base:block,build:block,peak:block,assessment:'Returning',reason:'Rebuild',pace:'standard'})});
  const activities = [10,200,300,430].map(age=>({sport_type:'Ride',moving_time:age===10?3600:10800,
    start_date:iso(addDays(new Date(),-age))}));
  for (const twoADaysAllowed of [true,false]) for (const maxHours of [5,8,12])
    for (const volume of ['0','60','150']) for (const experience of ['Intermediate','Advanced']) {
      const options = {agent,metrics:{engine:'v2',useStravaHistory:true,experience},activities,planType:'triathlon',
        maxHours,twoADaysAllowed,raceType:'Half Ironman (70.3)',raceDate:iso(addDays(addWeeks(start,13),6)),
        coachingReview:{safety:'clear',levels:{bike:'returning',run:'returning'},minutes:{bike:volume,run:volume,swim:'60'}}};
      const r = await finalize(options);
      const label = [twoADaysAllowed,maxHours,volume,experience,r.payload.error].join(' ');
      if (volume === '0') {
        assert.equal(r.response.status,200,label);
        assert.equal(r.calls.length,1,label);
        assert.ok(r.payload.projectedWeeks > 14,label);
        assert.match(r.payload.readinessWarnings.join(' '),/not a race-ready promise/,label);
        assert.equal(r.payload.plan.params.raceDate,options.raceDate,label);
        const retry = await finalize({...options,raceDate:iso(addDays(addWeeks(start,r.payload.projectedWeeks-1),6))});
        assert.equal(retry.response.status,200,label+' '+retry.payload.error);
        continue;
      }
      assert.equal(r.response.status,200,label);
      assert.equal(r.calls.length,1,label);
      const {p_plan,p_sessions} = r.calls[0].args;
      const advanced = experience === 'Advanced';
      const peak = title => Math.max(...p_sessions.filter(s=>s.title===title && s.date<options.raceDate).map(s=>s.duration));
      assert.ok(peak('Long Ride') >= (advanced?180:150),label);
      assert.ok(peak('Long Run') >= (advanced?90:75),label);
      assert.ok(p_sessions.find(s=>s.title==='Long Ride').duration <= Number(volume),label);
      for(const w of p_plan.weeks.slice(0,-1)){
        const ws = p_sessions.filter(s=>Object.hasOwn(w.days,s.date));
        assert.ok(ws.reduce((n,s)=>n+(s.duration||0),0)<=maxHours*60,label+' '+w.startDate);
        if(w.phase==='Peak')assert.ok(ws.some(s=>/swim/i.test(s.sport)),label+' '+w.startDate);
      }
    }
});

test('historical rides never override inactivity, gentle coaching, or run limits', async () => {
  const {athleteRecord, planBuild, paths} = await load('utils/coachV2.ts');
  const today=Date.parse('2026-12-27');
  const rows=[10,200,300,430].map(age=>({sport_type:'Ride',moving_time:age===10?3600:10800,
    start_date:new Date(today-age*86400000).toISOString()}));
  const meta=Array.from({length:10},(_,i)=>({phase:'Build',startDate:iso(addWeeks(start,i))}));
  const options={planType:'triathlon',raceType:'Half Ironman (70.3)',experience:'Advanced',maxHours:9,
    raceDate:iso(addWeeks(start,11)),assessment:{baseline:{bike:60,run:60},levels:{bike:'returning',run:'returning'}}};
  function limits(activities,pace) {
    const record=athleteRecord(activities,today);
    return Object.values(planBuild(meta,options,paths(options,record),record,{pace}));
  }
  const steady=limits(rows,'standard'),gentle=limits(rows,'gentle');
  assert.equal(steady[0].bike.limit,33);
  assert.equal(gentle[0].bike.limit,33);
  assert.equal(steady.at(-1).bike.limit,180);
  assert.equal(gentle.at(-1).bike.limit,123);
  assert.equal(limits(rows.slice(1),'standard').at(-1).bike.limit,168);
  assert.equal(limits(rows.slice(0,3),'standard').at(-1).bike.limit,168);
  assert.ok(steady.every((t,i)=>t.run.limit<=33+8*i && t.bike.limit<=33+20*i));
});

test('flexible readiness saves no-history, sparse manual and explicit-zero plans without false approval', async t => {
  routeClock(t)('2027-01-04T12:00:00Z');
  const block = {focus:'balanced',objective:'Build durability'};
  const agent = async request => {
    const input = JSON.parse(request.input);
    if (request.instructions.includes('Independently')) {
      if (input.notes === 'hold') return {output_text:JSON.stringify({approved:false,summary:'Medical restriction: not cleared to train.'})};
      if (input.notes === 'history-gap')
        return {output_text:JSON.stringify({approved:false,summary:'Opening weekend stacks bike and run despite no recorded training. Clarify recent unrecorded training.'})};
      return {output_text:JSON.stringify({approved:true,summary:'Checked'})};
    }
    return {output_text:JSON.stringify({base:block,build:block,peak:block,assessment:'Uncertain',reason:'No recording',pace:'gentle'})};
  };
  const base = {agent,planType:'triathlon',raceType:'Half Ironman (70.3)',maxHours:8,restDay:'Monday',twoADaysAllowed:false,
    raceDate:'2027-02-20',metrics:{engine:'v2',useStravaHistory:true,experience:'Beginner'}};
  const none = await finalize({...base,activities:[],coachingReview:{safety:'clear',minutes:{},longest:{}}});
  assert.equal(none.response.status,200,none.payload.error);
  assert.equal(none.calls.length,1);
  const nonePlan = none.calls[0].args.p_plan;
  assert.equal(nonePlan.params.raceDate,'2027-02-20');
  assert.equal(nonePlan.params.assessment.sources.run,'unknown');
  assert.equal(nonePlan.params.assessment.baseline.run,null);
  assert.notEqual(nonePlan.params.assessment.baseline.run,0);
  assert.equal(nonePlan.metadata.paths.run.basis,'unknown');
  assert.ok(!nonePlan.params.bikeFtp && !nonePlan.params.runPace);
  assert.match(none.payload.readinessWarnings.join(' '),/not a race-ready promise/);
  assert.ok(none.payload.validationWarnings >= none.payload.readinessWarnings.length);
  assert.ok(none.payload.validationWarnings > 0);
  assert.equal(typeof none.payload.validationWarnings,'number');
  assert.deepEqual(none.payload.plan,JSON.parse(JSON.stringify(nonePlan)));
  for (const row of none.calls[0].args.p_sessions) {
    assert.ok(row.date >= '2027-01-04');
    assert.notEqual(new Date(row.date+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'long',timeZone:'UTC'}),'Monday');
  }
  const weeks = new Map();
  for (const row of none.calls[0].args.p_sessions) {
    const week = nonePlan.weeks.find(w => Object.hasOwn(w.days,row.date));
    weeks.set(week.startDate,(weeks.get(week.startDate)||0)+(row.duration||0));
  }
  for (const minutes of weeks.values()) assert.ok(minutes <= 8*60);

  const sparse = await finalize({...base,athleteNotes:'history-gap',activities:[{sport_type:'Ride',moving_time:20*60,start_date:'2026-12-20T12:00:00Z'}],
    coachingReview:{safety:'clear',minutes:{bike:'150',run:'90',swim:'40'},longest:{bike:'70',run:'40'},levels:{bike:'regular',run:'regular',swim:'regular'}}});
  assert.equal(sparse.response.status,200,sparse.payload.error);
  const sparsePlan = sparse.calls[0].args.p_plan;
  assert.equal(sparsePlan.params.assessment.sources.bike,'athlete');
  assert.equal(sparsePlan.params.assessment.baseline.bike,150);
  assert.equal(sparsePlan.metadata.paths.bike.basis,'confirmed');
  assert.equal(sparsePlan.metadata.paths.bike.start,70);
  assert.equal(sparse.payload.plan.metadata.review.approved,false);
  assert.equal(sparse.payload.plan.metadata.review.adjusted,false);
  assert.equal(sparse.payload.plan.metadata.review.independentApproval,false);
  assert.ok(sparse.calls[0].args.p_sessions.some(s => s.title === 'Long Ride' && s.duration > 20));
  const approvedTwin = await finalize({...base,athleteNotes:'confirmed week stands',activities:[{sport_type:'Ride',moving_time:20*60,start_date:'2026-12-20T12:00:00Z'}],
    coachingReview:{safety:'clear',minutes:{bike:'150',run:'90',swim:'40'},longest:{bike:'70',run:'40'},levels:{bike:'regular',run:'regular',swim:'regular'}}});
  assert.equal(approvedTwin.response.status,200,approvedTwin.payload.error);
  const signature = rows => rows.map(s => [s.date,s.sport,s.title,s.duration]);
  assert.deepEqual(JSON.parse(JSON.stringify(signature(sparse.calls[0].args.p_sessions))), JSON.parse(JSON.stringify(signature(approvedTwin.calls[0].args.p_sessions))));
  assert.equal(approvedTwin.payload.plan.metadata.review.approved,true);
  assert.deepEqual(sparse.payload.plan,JSON.parse(JSON.stringify(sparse.calls[0].args.p_plan)));
  assert.deepEqual(sparse.calls[0].args.p_sessions.map(s=>[s.date,s.raw.title,s.duration]),
    sparsePlan.weeks.flatMap(w=>Object.entries(w.days).flatMap(([date,slots])=>slots.map(s=>[date,s.title,s.durationMinutes??null]))));

  const zero = await finalize({...base,activities:[],metrics:{...base.metrics,useStravaHistory:false},
    coachingReview:{safety:'clear',minutes:{bike:'0',run:'0',swim:'0'},longest:{}}});
  assert.equal(zero.response.status,200,zero.payload.error);
  assert.equal(zero.calls[0].args.p_plan.metadata.paths.bike.basis,'introductory');
  assert.equal(zero.calls[0].args.p_plan.params.assessment.baseline.swim,0);
  assert.notEqual(zero.calls[0].args.p_plan.params.assessment.sources.swim,nonePlan.params.assessment.sources.swim);
  assert.match(zero.payload.readinessWarnings.join(' '),/introductory|not a race-ready promise/);
  assert.equal(zero.calls[0].args.p_race_date,'2027-02-20');

  const held = await finalize({...base,athleteNotes:'No running until cleared.',coachingReview:{safety:'hold',minutes:{}}});
  assert.equal(held.response.status,422);
  assert.equal(held.calls.length,0);
  const veto = await finalize({...base,activities:[],coachingReview:{safety:'clear',minutes:{bike:'90',run:'60',swim:'30'},longest:{}},athleteNotes:'hold'});
  assert.equal(veto.response.status,422);
  assert.equal(veto.payload.code,'COACH_REVIEW');
  assert.equal(veto.calls.length,0);
  const historyOnly = await finalize({...base,athleteNotes:'history-gap',activities:[],coachingReview:{safety:'clear',minutes:{bike:'90',run:'60',swim:'30'},longest:{bike:'45',run:'30'}}});
  assert.equal(historyOnly.response.status,200,historyOnly.payload.error);
  assert.equal(historyOnly.calls.length,1);
  assert.equal(historyOnly.payload.plan.metadata.review.independentApproval,false);
  assert.match(historyOnly.payload.reviewWarning,/no recorded training/);
  assert.ok(historyOnly.payload.validationWarnings >= 1);
  assert.deepEqual(JSON.parse(JSON.stringify(historyOnly.payload.plan)),JSON.parse(JSON.stringify(historyOnly.calls[0].args.p_plan)));
});

test('unknown history uses an experience template, not a peak or a zero', async t => {
  routeClock(t)('2027-01-04T12:00:00Z');
  const block = {focus:'balanced',objective:'Build durability'};
  const agent = async request => ({output_text:JSON.stringify(request.instructions.includes('Independently')
    ? {approved:true,summary:'Checked'} : {base:block,build:block,peak:block,assessment:'Template',reason:'No logs',pace:'gentle'})});
  const run = experience => finalize({agent,planType:'triathlon',raceType:'Half Ironman (70.3)',maxHours:8,twoADaysAllowed:true,
    raceDate:'2027-06-20',metrics:{engine:'v2',useStravaHistory:false,experience},coachingReview:{safety:'clear',minutes:{},longest:{}}});
  const novice = await run('Beginner');
  const advanced = await run('Advanced');
  assert.equal(novice.response.status,200,novice.payload.error);
  assert.equal(advanced.response.status,200,advanced.payload.error);
  const pace = result => {
    const plan = result.calls[0].args.p_plan;
    const rows = result.calls[0].args.p_sessions;
    assert.equal(plan.params.assessment.baseline.bike,null);
    assert.notEqual(plan.params.assessment.baseline.bike,0);
    assert.ok(!plan.params.bikeFtp && !plan.params.runPace && !plan.params.swimPace);
    const weekly = Object.values(plan.metadata.paths).reduce((sum, path) => sum + path.weekly, 0);
    assert.ok(weekly <= 8 * 60);
    assert.ok(plan.metadata.paths.bike.start < plan.metadata.paths.bike.peak);
    const rides = rows.filter(s => s.title === 'Long Ride').map(s => s.duration);
    for (const week of plan.weeks) {
      const minutes = rows.filter(s => Object.hasOwn(week.days, s.date)).reduce((sum, s) => sum + (s.duration || 0), 0);
      assert.ok(minutes <= 8 * 60);
    }
    return { start: plan.metadata.paths.bike.start, first: rides[0], peak: Math.max(...rides) };
  };
  const easy = pace(novice);
  const trained = pace(advanced);
  assert.ok(easy.start < trained.start);
  assert.ok(easy.first < trained.peak);
  assert.ok(easy.first < easy.peak || easy.peak < trained.peak);
  assert.deepEqual(novice.payload.plan, JSON.parse(JSON.stringify(novice.calls[0].args.p_plan)));
});

test('70.3 prescriptions name warmup, work and cooldown that sum to the delivered duration', async () => {
  const calibration = await load('utils/calibration.ts');
  const phases = ['Base', 'Base', 'Base', 'Build', 'Build', 'Build', 'Peak', 'Peak', 'Taper', 'Taper'];
  const weeksFor = params => phases.map((phase, i) => triathlon.buildTriathlonWeekScaffold({
    userParams: params,
    index: i,
    totalWeeks: 10,
    weekMeta: {
      label: `Week ${i + 1}`,
      phase,
      startDate: iso(addWeeks(new Date('2027-01-04T12:00:00'), i)),
      deload: i > 0 && i < 8 && (i + 1) % 4 === 0,
    },
  }));
  const flat = week => Object.entries(week.days).flatMap(([date, slots]) => slots.map(session => ({ ...session, date })));
  const segmentSum = details => {
    const line = String(details || '').split('\n').find(item => item.startsWith('Workout:')) || '';
    assert.match(line, /^Workout: \d+min\. /);
    const parts = [...line.replace(/^Workout:\s*\d+min\.\s*/, '').matchAll(/(\d+) min\b/g)].map(match => Number(match[1]));
    assert.ok(parts.length >= 1, line);
    return parts.reduce((sum, part) => sum + part, 0);
  };
  const trained = {
    raceType: '70.3', raceDate: '2027-06-20', maxHours: 10, experience: 'Intermediate', restDay: 'Monday',
    twoADaysAllowed: true, bikeFtp: 220, runPace: '7:30 / mi', paceUnit: 'mi', swimPace: '1:45 / 100m', swimComfort: 'strong',
    assessment: { levels: { swim: 'regular', bike: 'regular', run: 'regular' } },
  };
  const returning = {
    raceType: 'Half Ironman (70.3)', raceDate: '2027-06-20', maxHours: 8, experience: 'Returning', restDay: 'Monday',
    swimComfort: 'developing', assessment: { levels: { swim: 'returning', bike: 'returning', run: 'returning' } },
  };
  const trainedWeeks = weeksFor(trained);
  const returningWeeks = weeksFor(returning);
  for (const week of [...trainedWeeks, ...returningWeeks]) {
    const sessions = flat(week).filter(session => session.type !== 'race_day');
    assert.ok(sessions.length > 0);
    for (const session of sessions) {
      assert.ok(session.durationMinutes > 0);
      assert.ok(String(session.details).length > 40);
      assert.equal(segmentSum(session.details), session.durationMinutes, session.title + ' ' + session.details);
    }
  }
  const opening = flat(trainedWeeks[0]);
  const openingDates = new Map(opening.map(session => [session.type, session.date]));
  assert.equal(openingDates.get('long_ride'), openingDates.get('brick_run'));
  assert.notEqual(openingDates.get('long_ride'), openingDates.get('long_run'));
  const swims = opening.filter(session => session.sport === 'swim');
  assert.ok(swims.length >= 2 && swims.length <= 3);
  assert.ok(swims.some(session => /catch-up drill/.test(session.details) && /easy swim recovery/.test(session.details)));
  assert.ok(swims.some(session => /smooth aerobic swim repeat/.test(session.details) && !/catch-up drill/.test(session.details)));
  const warmup = opening.find(session => session.type === 'long_ride').details.match(/(\d+) min [^+\n]*warmup/);
  assert.ok(warmup && Number(warmup[1]) <= 15);
  const build = flat(trainedWeeks[4]);
  const threshold = build.find(session => session.title === 'Bike Threshold');
  assert.ok(threshold);
  assert.match(threshold.details, /95-100% FTP/);
  assert.match(threshold.intensity, /95-100% FTP|209-220W/);
  const taperRide = flat(trainedWeeks[8]).find(session => session.type === 'long_ride');
  const peakRide = flat(trainedWeeks[6]).find(session => session.type === 'long_ride');
  const firstRide = opening.find(session => session.type === 'long_ride');
  assert.ok(firstRide.durationMinutes < peakRide.durationMinutes);
  assert.ok(taperRide.durationMinutes < peakRide.durationMinutes);
  assert.doesNotMatch(taperRide.details, /threshold/);
  const cautious = flat(returningWeeks[4]);
  const cautiousText = cautious.map(session => [session.title, session.purpose, session.details, session.intensity].join(' ')).join('\n');
  assert.equal(cautious.some(session => /Threshold|Tempo/.test(session.title)), false);
  assert.equal(cautious.find(session => session.sport === 'bike' && session.priority === 'key').title, 'Bike Endurance');
  assert.doesNotMatch(cautiousText, /\d:\d\d|FTP|\bthreshold\b|\btempo\b|82-90/i);
  const labeledReturning = weeksFor({ ...trained, experience: 'Intermediate', assessment: returning.assessment });
  assert.equal(flat(labeledReturning[4]).some(session => /Threshold/.test(session.title)), false);
  calibration.calibrate(trainedWeeks, { ...trained, bikeFtp: undefined, runPace: undefined, swimPace: undefined }, '2027-01-04');
  const benchmark = flat(trainedWeeks[2]).find(session => session.title === 'Bike Benchmark');
  assert.ok(benchmark, 'trained base week should offer a bike benchmark');
  assert.match(benchmark.details, /15 min/);
  assert.match(benchmark.details, /20 min hard/);
  assert.match(benchmark.details, new RegExp(`Cool down easily for ${benchmark.durationMinutes - 35} min`));
  calibration.calibrate(returningWeeks, returning, '2027-01-04');
  const returningText = returningWeeks.flatMap(flat).map(session => session.details).join('\n');
  assert.doesNotMatch(returningText, /20 min hard|30 min at a hard/);

  const guarded = weeksFor(trained)[4];
  const guardedSession = Object.values(guarded.days).flat().find(session => session.title === 'Bike Threshold');
  guardedSession.durationMinutes -= 5;
  guardedSession.coachNote = 'Finish comfortably. Review effort before increasing work.';
  const guardedDetails = guardedSession.details;
  const custom = weeksFor(trained)[0];
  const customSession = Object.values(custom.days).flat().find(session => session.type === 'long_ride');
  customSession.details = customSession.details.replace('progressive', 'context-specific');
  const secondary = weeksFor(trained)[1];
  const secondarySession = Object.values(secondary.days).flat().find(session => session.type === 'swim_endurance');
  secondarySession.title = 'Secondary Swim';
  secondarySession.durationMinutes -= 4;
  const beforeSecondary = secondarySession.details;
  triathlon.alignHalfPrescriptions([guarded, custom, secondary], trained);
  assert.equal(guardedSession.details, guardedDetails);
  assert.match(customSession.details, /context-specific/);
  assert.equal(secondarySession.details, beforeSecondary);
  const trimmed = weeksFor(trained)[0];
  const trimmedRide = Object.values(trimmed.days).flat().find(session => session.type === 'long_ride');
  trimmedRide.durationMinutes = 8;
  triathlon.alignHalfPrescriptions([trimmed], trained);
  assert.equal(segmentSum(trimmedRide.details), 8);
  assert.match(trimmedRide.coachNote, /Fuel every/);
  const inexperienced = weeksFor({ ...trained, experience: 'Inexperienced' })[4];
  assert.doesNotMatch(flat(inexperienced).map(session => `${session.title} ${session.details}`).join('\n'), /Bike Threshold|Run Threshold|95-100% FTP/);
  const reduced = weeksFor(trained)[4];
  const reducedBike = Object.values(reduced.days).flat().find(session => session.title === 'Bike Threshold');
  assert.ok(reducedBike);
  reducedBike.durationMinutes = 30;
  triathlon.alignHalfPrescriptions([reduced], trained);
  assert.equal(reducedBike.title, 'Bike Endurance');
  assert.equal(segmentSum(reducedBike.details), 30);
  assert.doesNotMatch(reducedBike.intensity, /threshold|95-100%|209-220W/i);
});

test('70.3 route persists trimmed durations and does not invent a hard test for returning athletes', async t => {
  routeClock(t)('2027-01-04T12:00:00Z');
  const block = { focus: 'balanced', objective: 'Build durability' };
  const agent = async request => ({ output_text: JSON.stringify(request.instructions.includes('Independently')
    ? { approved: true, summary: 'Checked' }
    : { base: block, build: block, peak: block, assessment: 'Template', reason: 'Manual inputs', pace: 'standard' }) });
  const shared = { agent, planType: 'triathlon', raceType: '70.3', maxHours: 8, twoADaysAllowed: true, raceDate: '2027-04-04', activities: [] };
  const trained = await finalize({ ...shared, metrics: { engine: 'v2', useStravaHistory: false, experience: 'Intermediate' },
    coachingReview: { safety: 'clear', minutes: { bike: '180', run: '40', swim: '40' }, longest: { bike: '70', run: '30' }, levels: { bike: 'regular', run: 'regular', swim: 'regular' } } });
  assert.equal(trained.response.status, 200, trained.payload.error);
  assert.equal(trained.calls.length, 1);
  const plan = trained.calls[0].args.p_plan;
  const rows = trained.calls[0].args.p_sessions;
  assert.deepEqual(rows.map(session => [session.date, session.raw.title, session.duration]),
    plan.weeks.flatMap(week => Object.entries(week.days).flatMap(([date, slots]) => slots.map(session => [date, session.title, session.durationMinutes ?? null]))));
  const owned = plan.weeks.flatMap(week => Object.values(week.days).flat()).filter(session =>
    /Workout:\s*\d+min\. \d+ min /.test(session.details || '') && !/benchmark|calibration/i.test(session.title || ''));
  assert.ok(owned.length > 0);
  for (const session of owned) {
    const line = session.details.split('\n').find(item => item.startsWith('Workout: '));
    const parts = [...line.replace(/^Workout:\s*\d+min\.\s*/, '').matchAll(/(\d+) min\b/g)].map(match => Number(match[1]));
    assert.equal(parts.reduce((sum, part) => sum + part, 0), session.durationMinutes, session.title + ' ' + line);
  }
  assert.ok(plan.weeks.some(week => Object.values(week.days).flat().some(session => /Benchmark|Calibration/.test(session.title || ''))));
  const returning = await finalize({ ...shared, metrics: { engine: 'v2', useStravaHistory: false, experience: 'Returning' },
    coachingReview: { safety: 'clear', minutes: { bike: '40', run: '20', swim: '20' }, longest: {}, levels: { bike: 'returning', run: 'returning', swim: 'returning' } } });
  assert.equal(returning.response.status, 200, returning.payload.error);
  assert.equal(returning.calls.length, 1);
  const returningText = returning.calls[0].args.p_sessions.map(session => session.raw.details || '').join('\n');
  assert.doesNotMatch(returningText, /20 min hard|30 min at a hard|95-100% FTP|82-90% FTP/);
});

test('finalize saves explicit run HR text and durations, drops invalid bounds, and does not send them to the model', async t => {
  routeClock(t)('2027-01-04T12:00:00Z');
  const inputs = [];
  const agent = async request => {
    inputs.push(JSON.stringify(request.input ?? request.messages ?? ''));
    return { output_text: 'not-json' };
  };
  const valid = { easy: { low: 128, high: 142 }, threshold: { low: 162, high: 172 } };
  const call = metrics => finalize({
    agent, raceDate: '2027-04-04', planType: 'running', raceType: '10K', maxHours: 5, metrics,
  });
  const pace = { runPace: '8:00 / mi', paceUnit: 'mi' };
  const zoned = await call({ ...pace, runHrZones: valid });
  const absent = await call(pace);
  const invalid = await call({ ...pace, runHrZones: { easy: { low: 10, high: 20 }, threshold: { low: 180, high: 170 } } });
  assert.equal(zoned.response.status, 200, zoned.payload.error);
  assert.equal(absent.response.status, 200, absent.payload.error);
  assert.equal(invalid.response.status, 200, invalid.payload.error);
  const saved = result => result.calls[0].args.p_sessions;
  const host = value => JSON.parse(JSON.stringify(value));
  const shape = result => host(saved(result).map(session => [session.date, session.title, session.duration]));
  assert.deepEqual(shape(zoned), shape(absent));
  assert.deepEqual(shape(invalid), shape(absent));
  const text = result => host(saved(result).map(session => `${session.raw.details}\n${session.raw.intensity}`).join('\n'));
  assert.match(text(zoned), /128-142 bpm/);
  assert.doesNotMatch(text(zoned), /Threshold HR|162-172 bpm/);
  assert.equal(text(invalid), text(absent));
  assert.deepEqual(JSON.parse(JSON.stringify(zoned.calls[0].args.p_plan.params.runHrZones)), valid);
  assert.equal(invalid.calls[0].args.p_plan.params.runHrZones, undefined);
  assert.equal(absent.calls[0].args.p_plan.params.runHrZones, undefined);
  assert.ok(inputs.every(input => !input.includes('128-142') && !input.includes('average_heartrate') && !input.includes('max_heartrate')));
});

test('new plans persist executable workouts and make partial opening weeks explicit', async t => {
  const setClock = routeClock(t);
  const block = { focus: 'balanced', objective: 'Build durability' };
  const agent = async request => ({ output_text: JSON.stringify(request.instructions.includes('Independently')
    ? { approved: true, summary: 'Checked' }
    : { base: block, build: block, peak: block, assessment: 'Template', reason: 'Manual inputs', pace: 'standard' }) });
  const review = { safety: 'not_reported', minutes: { bike: '180', run: '100', swim: '70' }, longest: { bike: '90', run: '45' }, levels: { bike: 'regular', run: 'regular', swim: 'regular' } };
  const metrics = { engine: 'v2', experience: 'Intermediate', useStravaHistory: false,
    bikeFtp: 250, runPace: '7:30 / mi', paceUnit: 'mi', swimPace: '1:40 / 100m',
    runHrZones: { easy: { low: 128, high: 142 }, threshold: { low: 162, high: 172 } }, timeZone: 'UTC' };
  const shared = { agent, planType: 'triathlon', raceType: '70.3', maxHours: 8, twoADaysAllowed: true, raceDate: '2027-04-03', activities: [],
    coachingReview: review, metrics };
  setClock('2027-01-02T04:07:00Z');
  const fixture = await finalize(shared);
  assert.equal(fixture.response.status, 200, fixture.payload.error);
  const { p_plan: plan, p_sessions: rows } = fixture.calls[0].args;
  const first = rows.filter(s => s.date <= '2027-01-03');
  assert.ok(first.length > 0 && first.every(s => s.date >= '2027-01-02'));
  assert.equal(plan.metadata.openingWeek.partial, true);
  assert.equal(plan.metadata.openingWeek.eligibleDays, 2);
  assert.equal(plan.metadata.openingWeek.plannedMinutes, first.reduce((sum, s) => sum + s.duration, 0));
  assert.equal(plan.params.raceDate, '2027-04-03');
  const local = await finalize({ ...shared, metrics: { ...metrics, timeZone: 'America/Los_Angeles' } });
  assert.equal(local.response.status, 200, local.payload.error);
  assert.equal(local.calls[0].args.p_plan.metadata.openingWeek.eligibleFrom, '2027-01-01');
  assert.equal(local.calls[0].args.p_plan.metadata.openingWeek.eligibleDays, 3);
  assert.equal(local.calls[0].args.p_plan.params.raceDate, '2027-04-03');
  const invalid = await finalize({ ...shared, metrics: { ...metrics, timeZone: 'Garbage/Zone' } });
  assert.equal(invalid.response.status, 400);
  assert.equal(invalid.calls.length, 0);
  const brick = first.find(s => s.title === 'Brick Run');
  assert.ok(brick && typeof brick.structured_workout === 'string', JSON.stringify(first));
  assert.match(brick.structured_workout, /Main Set:/);
  assert.match(brick.structured_workout, /128-142 bpm/);
  assert.match(brick.details, /128-142 bpm/);
  const bike = rows.find(s => s.title === 'Long Ride' && s.structured_workout?.includes('65-75% FTP'));
  assert.ok(bike);
  assert.match(bike.structured_workout, /\d+-\d+W \(65-75% FTP\)/);
  const swim = rows.find(s => s.sport === 'swim' && /Swim Technique/.test(s.title) && s.structured_workout?.includes('catch-up drill'));
  assert.ok(swim);
  for (const row of rows.filter(s => s.structured_workout && s.duration && !/Swim Benchmark/.test(s.title))) {
    const parts = [...row.structured_workout.matchAll(/^- (\d+) min /gm)].map(match => Number(match[1]));
    assert.equal(parts.reduce((a, b) => a + b, 0), row.duration, row.title + ' ' + row.structured_workout);
  }
  const missing = rows.filter(s => s.duration && s.sport !== 'other' && !s.structured_workout);
  assert.deepEqual(JSON.parse(JSON.stringify(missing)), [], JSON.stringify(missing.slice(0, 4)));
  const returning = await finalize({ ...shared, metrics: { engine: 'v2', useStravaHistory: false, experience: 'Returning' },
    coachingReview: { safety: 'not_reported', minutes: { bike: '40', run: '20', swim: '20' }, longest: {},
      levels: { bike: 'returning', run: 'returning', swim: 'returning' } } });
  assert.equal(returning.response.status, 200, returning.payload.error);
  const unmeasured = returning.calls[0].args.p_sessions;
  const text = unmeasured.map(s => s.structured_workout).filter(Boolean).join('\n');
  assert.match(text, /RPE/);
  assert.doesNotMatch(text, /\d+-\d+ bpm|\d+-\d+W|\d+:\d\d\/mi|\d+:\d\d\s*\/\s*100m|20 min hard|30 min at a hard/);
  const returningMissing = unmeasured.filter(s => s.duration && s.sport !== 'other' && !s.structured_workout);
  assert.deepEqual(JSON.parse(JSON.stringify(returningMissing)), [], JSON.stringify(returningMissing.slice(0, 4)));
});


test('reduced sessions never retain longer structured intervals; legacy malformed details stay unstructured', async () => {
  const { structuredWorkoutFromDetails } = await load('utils/workoutPrescription.ts');
  const original = { title: 'Long Ride', sport: 'bike', type: 'long_ride', durationMinutes: 90, priority: 'anchor',
    details: 'Purpose: Aerobic strength.\nWorkout: 90min. 10 min warmup + 70 min aerobic + 10 min cooldown\nIntensity: Conversational', intensity: 'Conversational' };
  assert.match(structuredWorkoutFromDetails(original), /70 min aerobic/);
  assert.equal(structuredWorkoutFromDetails({ ...original, durationMinutes: 45 }), null);
  const result = adaptation.adaptNextWeek({ nextWeek: { days: { '2027-01-10': [original] } },
    inputs: { plannedCount: 5, completedCount: 4, complianceRatio: 0.8, missedAnchors: [{title:'Long Ride',durationMinutes:45}], nextWeekIsRaceWeek: false, nextWeekDeload: false } });
  const reduced = result.week.days['2027-01-10'][0];
  assert.equal(reduced.durationMinutes, 45);
  assert.doesNotMatch(reduced.details, /90min|70 min aerobic/);
  const structured = structuredWorkoutFromDetails(reduced);
  assert.ok(structured);
  assert.equal([...structured.matchAll(/^- (\d+) min /gm)].reduce((sum, m) => sum + Number(m[1]), 0), 45);
  assert.equal(structuredWorkoutFromDetails({ ...original, details: 'Custom athlete notes' }), null);
  const shortened = structuredWorkoutFromDetails({ title: 'Run Easy', sport: 'run', durationMinutes: 12, details: 'Workout: 12min easy aerobic run' });
  assert.match(shortened, /12 min run conversationally/);
});


test('running-only generation persists structured easy and tempo workouts without threshold HR on tempo', async t => {
  routeClock(t)('2027-01-04T12:00:00Z');
  const runHrZones = { easy: {low:128,high:142}, threshold: {low:162,high:172} };
  const result = await finalize({ raceDate:'2027-04-03', raceType:'Half Marathon', planType:'running', maxHours:5,
    metrics:{ runPace:'7:45 / mi', paceUnit:'mi', runHrZones, experience:'Intermediate' } });
  assert.equal(result.response.status,200,result.payload.error);
  const rows = result.calls[0].args.p_sessions.filter(s=>s.sport==='run');
  assert.ok(rows.length > 20);
  assert.ok(rows.every(s=>s.structured_workout), JSON.stringify(rows.filter(s=>!s.structured_workout).slice(0,2)));
  const easy = rows.find(s=>s.title==='Easy Run');
  assert.match(easy.structured_workout,/128-142 bpm/);
  assert.doesNotMatch(easy.structured_workout,/162-172 bpm/);
  const tempo = rows.find(s=>s.title==='Controlled Tempo Run');
  if (tempo) {
    assert.match(tempo.structured_workout,/RPE 6/);
    assert.doesNotMatch(tempo.structured_workout,/162-172 bpm/);
  }
});

test('70.3 peaks exceed minimum floors when a current opening and balanced weekly budget support it', async t => {
  routeClock(t)('2027-01-04T12:00:00Z');
  const block = {focus:'balanced',objective:'Build durability'};
  const agent = async request => ({output_text: JSON.stringify(request.instructions.includes('Independently') ?
    {approved:true,summary:'Checked'} : {base:block,build:block,peak:block,assessment:'Current inputs',reason:'Progressive training',pace:'standard'})});
  const shared={agent,planType:'triathlon',raceType:'70.3',raceDate:'2027-04-03',twoADaysAllowed:true,activities:[]};
  const summarize = (result, hours) => {
    assert.equal(result.response.status,200,result.payload.error);
    assert.equal(result.calls.length,1);
    const {p_plan:plan,p_sessions:rows}=result.calls[0].args;
    const rides=rows.filter(s=>s.title==='Long Ride'&&s.date<plan.params.raceDate);
    const peak=rides.reduce((best,s)=>s.duration>(best?.duration||0)?s:best,null);
    const peakWeek=plan.weeks.find(w=>Object.hasOwn(w.days,peak.date));
    const peakRows=rows.filter(s=>Object.hasOwn(peakWeek.days,s.date)&&s.sport!=='other');
    for (const w of plan.weeks) {
      const weekRows=rows.filter(s=>Object.hasOwn(w.days,s.date)&&s.sport!=='other');
      assert.ok(weekRows.reduce((n,s)=>n+s.duration,0)<=hours*60, w.label);
      for(const s of weekRows) {
        assert.equal(s.duration,s.raw.durationMinutes,s.title);
        assert.ok(s.duration%5===0 || s.duration===8, s.title+' '+s.duration);
        assert.ok(s.structured_workout, JSON.stringify(s));
        const declared = s.details.match(/^Workout:\s*(?:(\d+)h(?:\s+(\d+)min)?|(\d+)min)/im);
        assert.ok(declared, s.title+' '+s.details);
        assert.equal(declared[3] ? Number(declared[3]) : Number(declared[1])*60 + Number(declared[2] || 0), s.duration);
        if(/Swim Benchmark/.test(s.title)) continue;
        const segments=[...s.structured_workout.matchAll(/^- (\d+) min /gm)].map(m=>+m[1]);
        assert.equal(segments.reduce((n,x)=>n+x,0),s.duration,s.title+' '+s.structured_workout);
      }
    }
    return {plan,rows,rides,peak,peakRows};
  };
  const regular = {safety:'not_reported',minutes:{bike:'180',run:'100',swim:'70'},
    longest:{bike:'107',run:'50'},levels:{bike:'regular',run:'regular',swim:'regular'}};
  for(const [experience,hours,floor,expected] of [['Advanced',12,180,210],['Intermediate',8,150,180]]) {
    const result=await finalize({...shared,maxHours:hours,metrics:{engine:'v2',experience,useStravaHistory:false,bikeFtp:250,runPace:'7:30 / mi',swimPace:'1:40 / 100m'},coachingReview:regular});
    const {plan,rows,rides,peak,peakRows}=summarize(result,hours);
    assert.equal(plan.metadata.paths.bike.minimumPeak,floor);
    assert.equal(plan.metadata.paths.bike.peak,expected);
    assert.equal(rides[0].duration,105,'107 min cap is selected as 105, never inflated');
    assert.ok(peak.duration>floor,JSON.stringify({experience,peak,route:plan.metadata.paths.bike}));
    assert.ok(peak.duration<=expected);
    assert.ok(peakRows.some(s=>s.sport==='bike'&&s.title!=='Long Ride'&&s.duration>=30));
    assert.ok(peakRows.some(s=>s.sport==='run')&&peakRows.some(s=>s.sport==='swim'));
    const brick=rows.find(s=>s.title==='Brick Run');
    assert.equal(brick.duration,10,'Normal opening 12 min brick becomes 10 min');
    assert.ok(!rows.some(s=>s.sport!=='other'&&[12,107].includes(s.duration)));
    console.log('Peak fixture',experience,hours,peak.duration,peakRows.filter(s=>s.sport==='bike').reduce((n,s)=>n+s.duration,0));
  }
  const establishedRows=[1,8,15,22].flatMap(age=>[['Ride',107],['Ride',73],['Run',50],['Run',50],['Swim',35],['Swim',35]].map(([sport_type,minutes],i)=>({sport_type,moving_time:minutes*60,start_date:new Date(Date.parse('2027-01-04T12:00:00Z')-(age+i%2)*86400000).toISOString()})));
  const measured=await finalize({...shared,activities:establishedRows,maxHours:10,metrics:{engine:'v2',experience:'Advanced',useStravaHistory:true},
    coachingReview:{safety:'not_reported',minutes:{},longest:{},levels:{bike:'regular',run:'regular',swim:'regular'}}});
  const measuredPlan=summarize(measured,10);
  assert.equal(measuredPlan.plan.params.assessment.sources.bike,'recent activity');
  assert.equal(measuredPlan.plan.metadata.paths.bike.basis,'recent sessions');
  assert.equal(measuredPlan.plan.metadata.paths.bike.peak,210);
  assert.ok(measuredPlan.peak.duration>180);
  const supportedReturn={...regular,minutes:{bike:'150',run:'100',swim:'70'},longest:{bike:'85',run:'50'},levels:{bike:'returning',run:'returning',swim:'regular'}};
  const returningSupported=await finalize({...shared,maxHours:12,metrics:{engine:'v2',experience:'Advanced',useStravaHistory:false},coachingReview:supportedReturn});
  const returnPlan=summarize(returningSupported,12);
  assert.equal(returnPlan.plan.metadata.paths.bike.peak,210);
  assert.equal(returnPlan.rides[0].duration,85);
  assert.ok(returnPlan.peak.duration>180 && returnPlan.peak.duration<=210);
  console.log('Verified history peak',measuredPlan.peak.duration,'supported return peak',returnPlan.peak.duration);
  // An experienced returning athlete with thin evidence or an old long ride
  // alone must not seed a new ambitious opening or invent a larger target.
  const old=[{sport_type:'Ride',moving_time:176*60,start_date:'2026-11-29'}];
  for(const [label,review] of [
    ['low',{safety:'not_reported',minutes:{bike:'40',run:'40',swim:'40'},longest:{},levels:{bike:'returning',run:'returning',swim:'returning'}}],
    ['unknown',{safety:'not_reported',minutes:{},longest:{},levels:{bike:'returning',run:'returning',swim:'returning'}}]
  ]) {
    const result=await finalize({...shared,activities:old,maxHours:8,metrics:{engine:'v2',experience:'Advanced',useStravaHistory:true},coachingReview:review});
    const {plan,rides,peak}=summarize(result,8);
    assert.equal(plan.metadata.paths.bike.peak,180);
    assert.ok(rides[0].duration<=45,label);
    assert.ok(peak.duration<=180);
    if(peak.duration<180) assert.match(result.payload.readinessWarnings.join(' '),/Long Ride peaks at/);
  }
  const tight=await finalize({...shared,maxHours:5,metrics:{engine:'v2',experience:'Advanced',useStravaHistory:false},coachingReview:{...regular,minutes:{bike:'120',run:'80',swim:'50'},longest:{bike:'75',run:'40'}}});
  const {plan:tightPlan,peak:tightPeak}=summarize(tight,5);
  assert.equal(tightPlan.metadata.paths.bike.peak,180);
  assert.ok(tightPeak.duration<=180);
  const limited={safety:'not_reported',minutes:{bike:'0',run:'60',swim:'60'},longest:{},levels:{bike:'returning',run:'returning',swim:'regular'}};
  const constrained={...shared,maxHours:8,metrics:{engine:'v2',experience:'Advanced',useStravaHistory:false},coachingReview:limited};
  const offer=await finalize(constrained), offered=summarize(offer,8);
  assert.equal(offered.plan.metadata.paths.bike.peak,180);
  assert.match(offer.payload.readinessWarnings.join(' '),/not a race-ready promise/);
  assert.ok(offer.payload.constrainedPlanToken);
  const accepted=await finalize({...constrained,metrics:{...constrained.metrics,acceptConstrainedPlanToken:offer.payload.constrainedPlanToken}});
  const acceptedPlan=summarize(accepted,8).plan;
  assert.equal(acceptedPlan.metadata.constrainedPlan.accepted,true);
  assert.match(accepted.payload.readinessWarnings.join(' '),/not a race-ready promise/);
});

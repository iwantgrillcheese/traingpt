const v2=process.argv.includes('--v2');
const {paths,trajectory,progress,athleteRecord}=await load('utils/coachV2.ts');
const {assessPlan,applyBaseline}=await load('utils/planAssessment.ts');
// Offline characterization of the existing product. No requests, credentials or athlete data.
import { load } from './helpers/load-ts.mjs';
import assert from 'node:assert/strict';
const { buildTriathlonWeekScaffold } = await load('utils/buildTriathlonScaffold.ts');
const { buildRunningPlanScaffold } = await load('utils/buildRunningScaffold.ts');
const { enforceTriathlonScheduleConstraints } = await load('utils/enforceTriathlonScheduleConstraints.ts');
const { enforceTriathlonTimeBudget } = await load('utils/enforceTriathlonTimeBudget.ts');
const { calibrate } = await load('utils/calibration.ts');
const { readDraft } = await load('mobile/src/utils/voiceDraft.ts');
const { adaptNextWeek } = await load('utils/adaptNextWeek.ts');
const { history, current } = await load('mobile/src/utils/fitness.ts');
const { consult } = await load('utils/coachingPolicy.ts');
const start = '2026-09-21';
const day = (n) => new Date(Date.parse(start) + n * 86400000).toISOString().slice(0, 10);
const sports = ['swim', 'bike', 'run'];
const steady = [60, 150, 120];
const measurements = { bike: 240, run: 285, swim: 98 };
const profiles = {
  novice: ['Beginner', 'new', [0, 0, 0], {}, 'I want to finish. Open water worries me.'],
  returning: ['Advanced', 'strong', [10, 20, 15], {}, 'I trained consistently last season.'],
  consistent: ['Advanced', 'strong', steady, {}, 'I trained consistently last season.'],
  measured: ['Advanced', 'strong', steady, measurements, 'I have current results.'],
  cyclist: ['Advanced', 'new', [0, 245, 0], { bike: 270 }, 'I have never trained as a runner or swimmer.'],
  runner: [
    'Advanced',
    'new',
    [0, 0, 245],
    { run: 260 },
    'I cannot swim continuously and have never trained on a bike.',
  ],
  stale: [
    'Intermediate',
    'comfortable',
    null,
    measurements,
    'My results are from last year. No history shared.',
  ],
  restricted: [
    'Intermediate',
    'comfortable',
    steady,
    {},
    'I am returning from injury. No running until cleared.',
  ],
};
const all = (w) =>
  Object.values(w.days)
    .flat()
    .filter((x) => typeof x === 'object' && x.type !== 'race_day');
const minutes = (w) => all(w).reduce((n, x) => n + (x.durationMinutes || 0), 0);
function scaffold(p, n, recent, dates,assessment) {
  // Mirror buildPlanMeta for the two tested horizons (both >= 10 weeks).
  const weekMeta = Array.from({ length: n }, (_, i) => ({
    label: 'Week ' + (i + 1),
    startDate: day(i * 7),
    phase: i < n / 2 - 2 ? 'Base' : i < n - 4 ? 'Build' : i < n - 2 ? 'Peak' : 'Taper',
    deload: i < n - 4 && i % 4 === 3,
  }));
  let targets;
  if(v2){
    const record=athleteRecord([],Date.parse(start));
    const params={...p,assessment};
    targets=trajectory(weekMeta,params,paths(params,record),record,{pace:'standard'});
    for(const w of weekMeta) w.plannedLong={bike:targets[w.startDate]?.bike?.limit,run:targets[w.startDate]?.run?.limit};
  }
  let weeks;
  if (p.planType === 'running') weeks = buildRunningPlanScaffold({ userParams: p, weekMeta });
  else {
    const raw = weekMeta.map((m, index) =>
      buildTriathlonWeekScaffold({ userParams: p, weekMeta: m, index, totalWeeks: n }),
    );
    assert.ok(raw.every(Boolean));
    const scheduled = enforceTriathlonScheduleConstraints({ ...p, weeks: raw });
    weeks = enforceTriathlonTimeBudget({ ...p, weeks: scheduled.weeks }).weeks;
  }
  if(v2)progress(weeks,targets);else applyBaseline(weeks,assessment);
  calibrate(weeks, p, start, recent, dates,assessment.eligible);
  return weeks;
}
const rows = [];
function evaluate(name, raceType, n, maxHours, restDay, runOnly) {
  const [experience, swimComfort, loadMinutes, metrics, notes] = profiles[name];
  const recent = loadMinutes
    ? Array.from({ length: 8 }, (_, i) =>
        Object.fromEntries(
          sports.map((s, j) => [s, name === 'returning' && i >= 4 ? steady[j] : loadMinutes[j]]),
        ),
      )
    : [];
  const results = history(
    Object.entries(metrics).map(([sport, value]) => ({
      sport,
      value,
      method: sport,
      date: day(name === 'stale' ? -180 : -7),
    })),
    start,
  );
  const [swim, bike, run] = sports.map((s) => current(results, s, start));
  const dates = { swim: swim?.date, bike: bike?.date, run: run?.date };
  const pace = (v) => Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0');
  const p = {
    raceType,
    raceDate: day(n * 7 - 1),
    experience,
    swimComfort,
    maxHours,
    restDay,
    athleteNotes: notes,
    planType: runOnly ? 'running' : 'triathlon',
    twoADaysAllowed: false,
    paceUnit: 'km',
    runPace: run && pace(run.value) + ' / km',
    bikeFtp: bike?.value,
    bikeFTP: bike?.value,
    swimPace: swim && pace(swim.value) + ' / 100m',
  };
  const draft = readDraft(
    'draft_plan',
    JSON.stringify({ ...p, event: raceType, target: 'Finish', hours: maxHours, doubles: false, notes }),
    start,
  );
  // Supply reviewed labels as ground truth. This does not test a speech extractor.
  const relevant = runOnly ? ['run'] : sports;
  const disciplines = Object.fromEntries(
    relevant.map((s) => {
      const level =
        name === 'novice' || (name === 'cyclist' && s !== 'bike') || (name === 'runner' && s !== 'run')
          ? 'new'
          : name === 'returning'
            ? 'returning'
            : name === 'stale'
              ? 'unknown'
              : 'regular';
      return [
        s,
        {
          level,
          testAccess: s !== 'swim' || swimComfort === 'strong',
          recentMinutes: recent.slice(0, 4).map((w) => w[s]),
        },
      ];
    }),
  );
  const decision = consult({
    asOf: start,
    event: { name: raceType, date: p.raceDate, sports: relevant },
    disciplines,
    results,
    sharedHistory: !!loadMinutes,
    limits: { minutes: maxHours * 60, blockedDays: [restDay === 'Monday' ? 1 : 5] },
    restrictions: { reviewed: true, hold: name === 'restricted' ? ['run'] : [] },
  });
  const expected = name === 'restricted' ? 'hold' : name === 'stale' ? 'clarify-baseline' : 'review-strategy';
  assert.equal(decision.action, expected, name + ' ' + raceType);
  assert.ok(
    (decision.testCandidates || []).every(
      (s) => disciplines[s].level === 'regular' && disciplines[s].testAccess,
    ),
  );
  if (name === 'measured') assert.ok(decision.disciplines.every((d) => d.target.kind === 'confirmed'));
  const shadow = {
    action: decision.action,
    reference: decision.openingReference,
    candidates: decision.testCandidates,
  };
  let weeks;
  try {
    const review={safety:'clear',power:true,levels:Object.fromEntries(relevant.filter(s=>disciplines[s].level!=='unknown').map(s=>[s,disciplines[s].level]))};
    const result=assessPlan(p,start,recent,results,review);
    if(result.error){
      assert.equal(name,'restricted',result.error);
      return {name,raceType,n,maxHours,restDay,shadow,held:true,issues:draft?[]:['voice-reject']};
    }
    weeks = scaffold(p, n, recent, dates,result.assessment);
  } catch (e) {
    if (e.constructor.name !== 'SchedulingConflict') throw e;
    return {
      name,
      raceType,
      n,
      maxHours,
      restDay,
      issues: draft ? [] : ['voice-reject'],
      conflict: e.message,
      shadow,
    };
  }
  const sessions = weeks.flatMap(all);
  const issues = [];
  if(name==='returning'&&minutes(weeks[0])>(runOnly?20:60))issues.push('excessive-opening');
  if (!draft) issues.push('voice-reject');
  if (name === 'restricted' && sessions.some((x) => x.sport === 'run')) issues.push('restriction-in-notes');
  if (name === 'cyclist' && sessions.some((x) => x.title === 'Run Benchmark'))
    issues.push('new-runner-tested');
  if (name === 'runner' && sessions.some((x) => x.title === 'Bike Benchmark'))
    issues.push('new-rider-tested');
  if (weeks.some((w) => minutes(w) > 60 * maxHours)) issues.push('over-budget');
  if (
    weeks.some((w) =>
      Object.entries(w.days).some(
        ([d, a]) => new Date(d).getUTCDay() === (restDay === 'Monday' ? 1 : 5) && a.length,
      ),
    )
  )
    issues.push('rest-day');
  if (
    weeks.some(
      (w) =>
        (w.deload || /Peak|Taper/.test(w.phase) || experience === 'Beginner') &&
        all(w).some((x) => /Benchmark/.test(x.title)),
    )
  )
    issues.push('protected-test');
  if (name === 'measured') {
    const easy = sessions.filter((x) => x.type === 'run_easy' && !/Benchmark|Calibration/.test(x.title));
    if (!easy.some((x) => /\d+:\d\d\s*\/\s*km/i.test(x.details))) issues.push('no-easy-pace');
  }
  if (name === 'stale' && (run || bike || swim)) issues.push('stale-used');
  const inputs = {
    plannedCount: 5,
    completedCount: 1,
    complianceRatio: 0.2,
    missedAnchors: [],
    nextWeekDeload: false,
    nextWeekIsRaceWeek: false,
  };
  const nextWeek = weeks[1];
  const paused = adaptNextWeek({ inputs: { ...inputs, trainingPaused: true }, nextWeek });
  if (paused.changes.length || JSON.stringify(paused.week) !== JSON.stringify(nextWeek))
    issues.push('paused-edit');
  const reset = adaptNextWeek({ inputs, nextWeek });
  if (minutes(reset.week) > minutes(nextWeek)) issues.push('missed-week-increase');
  return {
    name,
    raceType,
    n,
    maxHours,
    restDay,
    issues,
    shadow,
    opening: weeks.slice(0, 3).map(minutes),
    tests: weeks.flatMap((w, i) =>
      all(w)
        .filter((x) => /Benchmark/.test(x.title))
        .map((x) => [i + 1, x.sport]),
    ),
  };
}
for (const [runOnly, races] of [
  [true, ['5k', '10k', 'Half Marathon', 'Marathon']],
  [false, ['Sprint', 'Olympic', 'Half Ironman (70.3)', 'Ironman (140.6)']],
])
  for (const race of races)
    for (const n of [12, 20])
      for (const hours of runOnly ? [4, 7] : [6, 10])
        for (const rest of ['Monday', 'Friday']) {
          const group = Object.keys(profiles).map((k) => evaluate(k, race, n, hours, rest, runOnly));
          const returning = group.find((r) => r.name === 'returning'),
            consistent = group.find((r) => r.name === 'consistent');
          assert.ok(returning.shadow.reference < consistent.shadow.reference);
          if (
            returning.opening &&
            consistent.opening &&
            JSON.stringify(returning.opening) === JSON.stringify(consistent.opening)
          )
            returning.issues.push('identical-opening-volume');
          rows.push(...group);
        }
assert.equal(rows.length, 512);
const counts = {};
for (const row of rows) for (const issue of row.issues) counts[issue] = (counts[issue] || 0) + 1;
console.log(
  JSON.stringify(
    {
      profiles: rows.length,held:rows.filter(r=>r.held).length,
      shadowActions: Object.fromEntries(
        ['hold', 'clarify-baseline', 'review-strategy'].map((k) => [
          k,
          rows.filter((r) => r.shadow.action === k).length,
        ]),
      ),
      conflicts: rows.filter((r) => r.conflict).length,
      counts,
      ...(process.argv.includes('--details') ? { rows } : {}),
    },
    null,
    2,
  ),
);
if (process.argv.includes('--strict') && Object.keys(counts).length) process.exitCode = 1;

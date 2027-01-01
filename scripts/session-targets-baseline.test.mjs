// Offline regression checks for the final target writer.
// node --experimental-strip-types --test scripts/session-targets-baseline.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applySessionTargets, retainTarget } from '../utils/sessionTargets.ts';
import { applyBaseline } from '../utils/planAssessment.ts';

const now = Date.UTC(2026, 11, 31);
const history = [7, 14, 21].map(age => ({
  start_date: new Date(now - age * 86400000).toISOString(),
  sport_type: 'Run',
  moving_time: 2050,
  distance: 5000,
}));

function target(params, rows = history) {
  const session = { sport: 'run', type: 'run_easy', details: 'Run easily.', intensity: '' };
  const weeks = [{ days: { Monday: [session] } }];
  applySessionTargets(weeks, params, rows, now);
  const first = { ...session };
  applySessionTargets(weeks, params, rows, now);
  assert.deepEqual(session, first, 'reapplying targets must not duplicate the guidance');
  if (session.intensity) assert.ok(session.details.includes(session.intensity));
  return session.intensity;
}

test('explicit thresholds override slower activity averages in both units', () => {
  const metric = target({ paceUnit: 'km', runPace: '4:59' });
  const imperial = target({ paceUnit: 'mi', runPace: '8:01' });
  assert.match(metric, /^5:46–6:10\/km/);
  assert.match(imperial, /^9:16–9:56\/mi/);
  assert.doesNotMatch(metric + imperial, /Strava/);
});

test('without a threshold, 34:10 per 5 km yields an 11:00/mi reference only', () => {
  const guide = target({ paceUnit: 'mi' });
  assert.match(guide, /Recent Strava reference 11:00\/mi/);
  assert.match(guide, /not a threshold/);
  assert.equal(target({ paceUnit: 'mi' }, history.slice(0, 2)), '');
});

function refresh(session, params, rows = history) {
  const weeks = [{ days: { Monday: [session] } }];
  applySessionTargets(weeks, params, rows, now);
  const first = { ...session };
  applySessionTargets(weeks, params, rows, now);
  assert.deepEqual(session, first);
  assert.deepEqual(session.details.match(/^Intensity:.*$/gm), ['Intensity: ' + session.intensity]);
}

test('a bare stale easy pace yields to a valid threshold, including the normalized route suffix', () => {
  const run = { sport: 'run', type: 'run_easy', intensity: '11:00/mi', details: 'Intensity: 11:00/mi' };
  refresh(run, { paceUnit: 'mi', runPace: '8:01 / mi' });
  assert.equal(run.intensity, '9:16–9:56/mi at conversational effort.');
});

test('observed then explicit then revised pace replaces only the generated prefix', () => {
  const cue = 'Keep it easy, RPE 2–3/10.';
  const run = { sport: 'run', type: 'run_easy', intensity: cue, details: 'Run easily.' };
  refresh(run, { paceUnit: 'mi' });
  assert.match(run.intensity, /Strava reference 11:00\/mi/);
  refresh(run, { paceUnit: 'km', runPace: '4:59 / km' });
  assert.equal(run.intensity, `5:46–6:10/km at conversational effort. ${cue}`);
  refresh(run, { paceUnit: 'mi', runPace: '8:01' });
  assert.equal(run.details, `Run easily.\nIntensity: 9:16–9:56/mi at conversational effort. ${cue}`);
});

test('endurance power refreshes from history and revised FTP without losing cues', () => {
  const rides = history.map(row => ({ ...row, sport_type: 'Ride', average_watts: 105 }));
  const bike = { sport: 'bike', type: 'bike_endurance', intensity: 'Smooth cadence.', details: 'Spin.' };
  refresh(bike, {}, rides);
  assert.match(bike.intensity, /Strava reference 105 W/);
  refresh(bike, { bikeFtp: 200 }, rides);
  assert.equal(bike.intensity, '130-150W at endurance effort. Smooth cadence.');
  refresh(bike, { bikeFtp: 240 }, rides);
  assert.equal(bike.intensity, '156-180W at endurance effort. Smooth cadence.');
  for (const bikeFtp of [undefined, 0, -1, Infinity, 601]) {
    refresh(bike, { bikeFtp }, rides);
    assert.equal(bike.intensity, '156-180W at endurance effort. Smooth cadence.');
  }
});

test('missing or invalid thresholds leave numeric guidance alone and allow observed fallback', () => {
  for (const runPace of [undefined, '', '8:60', '0:00', '8:01 junk', '99:59']) {
    const run = { sport: 'run', type: 'run_easy', intensity: '11:00/mi', details: 'Intensity: 11:00/mi' };
    refresh(run, { paceUnit: 'mi', runPace });
    assert.equal(run.intensity, '11:00/mi');
    assert.match(target({ paceUnit: 'mi', runPace }), /Strava reference 11:00\/mi/);
  }
});

test('preserve special targets, protected sessions, and quality work', () => {
  for (const [sport, type, title, intensity] of [
    ['run', 'run_easy', 'Easy', 'Cap at 11:00/mi on hills.'],
    ['run', 'run_easy', 'Benchmark', '11:00/mi'],
    ['run', 'run_easy', 'Calibration', '11:00/mi'],
    ['run', 'run_easy', 'Race Day', '11:00/mi'],
    ['run', 'run_quality', 'Tempo', '8:05/mi during reps only.'],
    ['run', 'run_quality', 'Threshold', 'Controlled.'],
    ['bike', 'bike_endurance', 'Recovery', '110-136W (55-68% FTP)'],
    ['bike', 'bike_quality', 'Threshold', '190-200W during reps only.'],
  ]) {
    const session = { sport, type, title, intensity, details: `Intensity: ${intensity}` };
    const original = { ...session };
    refresh(session, { paceUnit: 'mi', runPace: '8:01', bikeFtp: 240 });
    assert.deepEqual(session, original);
  }
});

test('running scaffold refresh preserves the conversational priority and surrounding details', () => {
  const cue = '; conversational RPE 2–3/10 takes priority over pace.';
  const intensity = 'Approximately 10:15–10:55/mi' + cue;
  const run = { sport: 'run', type: 'run_easy', intensity,
    details: `Workout: Begin and finish gently.\nIntensity: ${intensity}\nCoach note: Stay easy.` };
  refresh(run, { paceUnit: 'km', runPace: '4:59 / km' });
  assert.equal(run.intensity, 'Approximately 5:46–6:10/km' + cue);
  assert.equal(run.details, `Workout: Begin and finish gently.\nIntensity: ${run.intensity}\nCoach note: Stay easy.`);
});

test('triathlon scaffold updates repeated easy and steady ranges across units', () => {
  const intensity = '10:15/mi-10:55/mi';
  const run = { sport: 'run', type: 'brick_run', intensity,
    details: `Workout: Start around ${intensity} and only progress toward 9:35/mi-10:05/mi if controlled.\nIntensity: ${intensity}` };
  refresh(run, { paceUnit: 'km', runPace: '4:59 / km' });
  assert.equal(run.intensity, '5:46/km-6:10/km');
  assert.equal(run.details, `Workout: Start around ${run.intensity} and only progress toward 5:21/km-5:39/km if controlled.\nIntensity: ${run.intensity}`);
  refresh(run, { paceUnit: 'mi', runPace: '8:01 / mi' });
  assert.equal(run.intensity, '9:16/mi-9:56/mi');
  assert.match(run.details, /toward 8:36\/mi-9:06\/mi if controlled/);
});

test('scaffold FTP refresh preserves distinct workout percentages and effort cues', () => {
  const intensity = '130-150W (65-75% FTP)';
  const ride = { sport: 'bike', type: 'bike_endurance', intensity,
    details: `Workout: Easy aerobic spin. Target 110-136W (55-68% FTP).\nIntensity: ${intensity}` };
  refresh(ride, { bikeFtp: 240 });
  assert.equal(ride.intensity, '156-180W (65-75% FTP)');
  assert.equal(ride.details, `Workout: Easy aerobic spin. Target 132-163W (55-68% FTP).\nIntensity: ${ride.intensity}`);
});

test('scaled long sessions retain the exact applyBaseline cue after target refresh', () => {
  const cue = ' Conversational throughout. Take breaks as needed.';
  const rpe = '; conversational RPE 2–3/10 takes priority over pace.';
  for (const [sport, type, intensity, expected] of [
    ['bike', 'long_ride', '130-150W (65-75% FTP)', '156-180W (65-75% FTP)'],
    ['run', 'long_run', '10:15/mi-10:55/mi', '5:46/km-6:10/km'],
    ['run', 'long_run', 'Approximately 10:15–10:55/mi' + rpe, 'Approximately 5:46–6:10/km' + rpe],
  ]) {
    const session = { sport, type, intensity, durationMinutes: 90, priority: 'anchor', details: `Intensity: ${intensity}` };
    applyBaseline([{ phase: 'Base', days: { Sunday: [session] } }], { baseline: { [sport]: 45 }, cautious: [sport] });
    assert.equal(session.durationMinutes, 45);
    assert.equal(session.intensity, intensity + cue);
    const before = session.details;
    refresh(session, { bikeFtp: 240, runPace: '4:59 / km', paceUnit: 'km' });
    assert.equal(session.intensity, expected + cue);
    assert.equal(session.details, before.replace(intensity, expected));
    assert.equal(session.durationMinutes, 45);
  }
});

test('bare and spaced CSS survive reapplication and enrichment without duplicate guidance', () => {
  const swim = { sport: 'swim', type: 'swim_technique', intensity: 'Smooth strokes.', details: 'Drills.' };
  for (const swimPace of ['1:45 / 100 m', '1:42', '1:40 / 100m']) {
    refresh(swim, { swimPace });
    assert.equal(swim.intensity, `CSS reference ${swimPace}. Stay relaxed. Smooth strokes.`);
    assert.equal(retainTarget('Drills.\nIntensity: Relax.', swim.intensity), swim.details);
  }
  const technique = { sport: 'swim', type: 'swim_technique',
    intensity: 'Technique-first; CSS 1:45 is a reference, not the goal.',
    details: 'Workout: Use CSS/threshold 1:45 only as a guide; stay smooth and relaxed.' };
  refresh(technique, { swimPace: '1:42 / 100 m' });
  assert.equal(technique.intensity, 'Technique-first; CSS 1:42 / 100 m is a reference, not the goal.');
  assert.match(technique.details, /Use CSS\/threshold 1:42 \/ 100 m only as a guide/);
});

test('a numeric details prescription wins over conflicting structured prose', () => {
  for (const [sport, type, target] of [
    ['run', 'run_easy', 'Never faster than 11:00/mi.'],
    ['bike', 'bike_endurance', 'Cap at 120 W.'],
    ['swim', 'swim_endurance', 'CSS 1:45 / 100 m'],
  ]) {
    const session = { sport, type, intensity: 'Stay relaxed.', details: `Workout: Easy.\nIntensity: ${target}` };
    const initial = { ...session };
    applySessionTargets([{ days: { Monday: [session] } }],
      { paceUnit: 'mi', runPace: '8:01', bikeFtp: 240, swimPace: '1:30' }, history, now);
    assert.deepEqual(session, initial);
  }
});

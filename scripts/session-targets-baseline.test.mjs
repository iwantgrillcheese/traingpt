// Offline characterization of the current target writer. Run with Node 22.18+
// node --test scripts/session-targets-baseline.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applySessionTargets } from '../utils/sessionTargets.ts';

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

test('prior numeric guidance survives this pass even with a faster explicit threshold', () => {
  // Characterize precedence here without endorsing the upstream choice of pace.
  const run = { sport: 'run', type: 'run_easy', intensity: '11:00/mi', details: 'Intensity: 11:00/mi' };
  applySessionTargets([{ days: { Monday: [run] } }], { paceUnit: 'mi', runPace: '8:01' }, history, now);
  assert.equal(run.intensity, '11:00/mi');
  assert.equal(run.details, 'Intensity: 11:00/mi');
});

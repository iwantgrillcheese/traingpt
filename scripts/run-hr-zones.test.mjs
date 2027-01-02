import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, addWeeks, formatISO, startOfWeek } from 'date-fns';
import { load } from './helpers/load-ts.mjs';

const zones = await load('utils/runHrZones.ts');
const running = await load('utils/buildRunningScaffold.ts');
const triathlon = await load('utils/buildTriathlonScaffold.ts');

const valid = { easy: { low: 128, high: 142 }, threshold: { low: 162, high: 172 } };
const plain = value => JSON.parse(JSON.stringify(value));
const iso = date => formatISO(date, { representation: 'date' });
const start = startOfWeek(new Date('2027-01-04T12:00:00Z'), { weekStartsOn: 1 });

function durations(weeks) {
  return weeks.flatMap(week => Object.values(week.days).flat())
    .filter(session => session && typeof session === 'object')
    .map(session => [session.type, session.durationMinutes, session.title]);
}

test('validated explicit bounds are kept; formulas, averages and inverted ranges are not', () => {
  assert.deepEqual(plain(zones.parseRunHrZones(valid)), valid);
  assert.equal(zones.parseRunHrZones(undefined), undefined);
  assert.equal(zones.parseRunHrZones(null), undefined);
  assert.equal(zones.parseRunHrZones({}), undefined);
  for (const raw of [
    { easy: { low: '128', high: '142' } },
    { easy: { low: 220 - 40, high: 180 } },
    { maxHr: 190, resting: 50 },
    { easy: { low: 170, high: 180 }, threshold: { low: 150, high: 160 } },
    { easy: { low: 120.5, high: 140 } },
    { easy: { low: 30, high: 50 } },
    { threshold: { low: 160, high: 210 } },
    '128-142',
  ]) assert.equal(zones.parseRunHrZones(raw), undefined, JSON.stringify(raw));
  assert.deepEqual(plain(zones.parseRunHrZones({ easy: valid.easy, threshold: { low: 'no' } })), { easy: valid.easy });
});

test('easy and long runs use stated bounds with pace/RPE secondary; missing zones stay RPE', () => {
  const paced = zones.withEasyHr('Approximately 8:15–8:55/mi; conversational RPE 2–3/10 takes priority over pace.', valid);
  assert.match(paced, /128-142 bpm/);
  assert.match(paced, /Pace\/RPE is secondary/);
  assert.match(paced, /8:15–8:55\/mi/);
  assert.equal(zones.withEasyHr('Conversational effort, RPE 2–3/10; walk breaks are welcome.', {}), 'Conversational effort, RPE 2–3/10; walk breaks are welcome.');
  const strides = zones.intensityWithRunHr('run_quality', 'Easy aerobic run with 4-6 relaxed strides if fresh.', '4 x 1 min relaxed stride', { runHrZones: valid });
  assert.doesNotMatch(strides, /bpm/);
  const tempo = zones.intensityWithRunHr('run_quality', 'Controlled RPE 6/10 during the steady section.', '15min controlled steady running', { runHrZones: valid });
  assert.equal(tempo, 'Controlled RPE 6/10 during the steady section.');
  const longer = zones.intensityWithRunHr('run_quality', 'Controlled around 7:25-7:40/mi.', '8 min controlled threshold, even effort', { runHrZones: valid });
  assert.match(longer, /162-172 bpm/);
  assert.match(longer, /longer work intervals only/);
  assert.match(longer, /7:25-7:40\/mi/);
  assert.match(longer, /128-142 bpm/);
});

test('legacy running payload is unchanged and valid zones do not move durations', () => {
  const weekMeta = [{ label: 'Week 8', phase: 'Build', startDate: iso(addWeeks(start, 7)), deload: false }];
  const base = {
    planType: 'running', raceType: 'Half Marathon', experience: 'Intermediate', maxHours: 6,
    raceDate: iso(addDays(addWeeks(start, 16), 6)), restDay: 'Monday', runPace: '7:30 / mi', paceUnit: 'mi',
  };
  const legacy = running.buildRunningPlanScaffold({ userParams: base, weekMeta });
  const absent = running.buildRunningPlanScaffold({ userParams: { ...base, runHrZones: undefined }, weekMeta });
  const zoned = running.buildRunningPlanScaffold({ userParams: { ...base, runHrZones: valid }, weekMeta });
  const invalid = running.buildRunningPlanScaffold({ userParams: { ...base, runHrZones: { easy: { low: 10, high: 20 } } }, weekMeta });
  assert.equal(JSON.stringify(legacy), JSON.stringify(absent));
  assert.equal(JSON.stringify(legacy), JSON.stringify(invalid));
  assert.deepEqual(durations(legacy), durations(zoned));
  const text = JSON.stringify(zoned);
  assert.match(text, /128-142 bpm/);
  assert.match(text, /Pace\/RPE is secondary/);
  const tempo = Object.values(zoned[0].days).flat().find(session => session.type === 'run_quality');
  if (tempo) assert.doesNotMatch(tempo.intensity, /162-172 bpm|Threshold HR/);
  assert.doesNotMatch(JSON.stringify(legacy), /bpm/);
});

test('triathlon easy/long HR, short strides without HR, watt bounds beside percentages, duration unchanged', () => {
  const weekMeta = { label: 'Week 10', phase: 'Build', startDate: '2027-03-08', deload: false };
  const base = {
    raceType: '70.3', raceDate: '2027-06-20', maxHours: 10, experience: 'Intermediate',
    restDay: 'Monday', bikeFtp: 220, runPace: '7:30 / mi', paceUnit: 'mi', swimComfort: 'strong',
  };
  const legacy = triathlon.buildTriathlonWeekScaffold({ userParams: base, weekMeta, index: 9, totalWeeks: 20 });
  const zoned = triathlon.buildTriathlonWeekScaffold({ userParams: { ...base, runHrZones: valid }, weekMeta, index: 9, totalWeeks: 20 });
  const manualOnly = triathlon.buildTriathlonWeekScaffold({
    userParams: { ...base, bikeFTP: 220, bikeFtp: undefined, runHrZones: undefined },
    weekMeta, index: 9, totalWeeks: 20,
  });
  assert.deepEqual(durations([legacy]), durations([zoned]));
  const sessions = Object.values(zoned.days).flat();
  const longRun = sessions.find(session => session.type === 'long_run');
  const quality = sessions.find(session => session.type === 'run_quality');
  assert.match(longRun.intensity, /128-142 bpm/);
  assert.match(longRun.intensity, /Pace\/RPE is secondary/);
  assert.equal(longRun.durationMinutes, Object.values(legacy.days).flat().find(session => session.type === 'long_run').durationMinutes);
  if (quality && /stride/i.test(quality.details) && !/controlled threshold/i.test(quality.details)) {
    assert.doesNotMatch(quality.intensity, /bpm/);
  }
  if (quality && /controlled threshold/i.test(quality.details)) {
    assert.match(quality.details + quality.intensity, /162-172 bpm/);
    assert.doesNotMatch(quality.details, /\d min relaxed stride[^\n]*bpm/);
  }
  const bike = sessions.find(session => session.type === 'long_ride' || session.type === 'bike_endurance');
  assert.match(bike.details, /\d+-\d+W \(\d+-\d+% FTP\)/);
  assert.match(JSON.stringify(manualOnly), /\d+-\d+W \(\d+-\d+% FTP\)/);
  assert.doesNotMatch(JSON.stringify(legacy), /128-142 bpm/);
  const returning = triathlon.buildTriathlonWeekScaffold({
    userParams: { ...base, experience: 'Returning', runHrZones: valid },
    weekMeta, index: 9, totalWeeks: 20,
  });
  const returningText = JSON.stringify(returning);
  assert.doesNotMatch(returningText, /95-100% FTP|Threshold HR/);
  assert.match(returningText, /128-142 bpm/);
});

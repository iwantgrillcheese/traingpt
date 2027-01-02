import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './helpers/load-ts.mjs';
const { consult } = await load('utils/coachingPolicy.ts');
const dates = { asOf: '2026-09-21', date: '2027-01-31' };
const discipline = (level = 'regular', n = 90) => ({ level, testAccess: true, recentMinutes: [n, n, n, n] });
const base = {
  asOf: dates.asOf,
  event: { name: '70.3', date: dates.date, sports: ['swim', 'bike', 'run'] },
  sharedHistory: true,
  limits: { minutes: 450, blockedDays: [1] },
  restrictions: { reviewed: true, hold: [] },
  results: [],
  disciplines: { swim: discipline(), bike: discipline(), run: discipline() },
};
const decide = (patch) => consult({ ...base, ...patch });
test('ask for only what is missing and never guess a race date', () => {
  assert.equal(decide({ event: undefined }).action, 'ask-event');
  for (const date of [undefined, '2026-09-01', '2027-02-30'])
    assert.equal(decide({ event: { ...base.event, date } }).action, 'ask-date');
  const q = decide({ limits: undefined });
  assert.equal(q.action, 'ask-availability');
  assert.equal(q.focus, 'event-preparation');
  assert.equal(
    decide({ limits: { minutes: 300, blockedDays: [0, 1, 2, 3, 4, 5, 6] } }).action,
    'resolve-conflict',
  );
});
test('hold, pause and fatigue outrank aggressive goals', () => {
  assert.equal(decide({ restrictions: undefined }).action, 'review-limits');
  assert.equal(decide({ restrictions: { reviewed: true, hold: ['run'] } }).reason, 'restricted-discipline');
  assert.equal(decide({ restrictions: { hold: ['run'] } }).reason, 'restricted-discipline');
  assert.equal(decide({ restrictions: { status: 'not_reported', hold: ['bike'] } }).reason, 'restricted-discipline');
  assert.equal(decide({ restrictions: { status: 'not_reported', reviewed: false } }).action, 'review-strategy');
  assert.equal(decide({ restrictions: { status: 'unknown' } }).action, 'review-limits');
  assert.equal(decide({ paused: true }).reason, 'paused');
  assert.equal(decide({ response: 'unusual-fatigue' }).reason, 'check-recovery');
  assert.equal(decide({ response: 'schedule-disruption' }).adaptation, 'rearrange');
});
test('each sport has independent experience and access', () => {
  for (const sport of base.event.sports)
    for (const level of ['new', 'returning', 'regular', 'unknown']) {
      const q = decide({ disciplines: { ...base.disciplines, [sport]: discipline(level) } });
      if (level === 'unknown') assert.equal(q.action, 'clarify-baseline');
      else assert.equal(q.testCandidates.includes(sport), level === 'regular');
      const noGear = decide({
        disciplines: { ...base.disciplines, [sport]: { ...discipline(), testAccess: false } },
      });
      assert.ok(!noGear.testCandidates.includes(sport));
    }
});
test('missing evidence, measured zero and consistent work stay distinct', () => {
  const q = decide({ sharedHistory: false });
  assert.equal(q.action, 'clarify-baseline');
  assert.ok(q.disciplines.every((d) => d.minutes === null));
  assert.equal(decide({}).openingReference, 270);
  assert.equal(decide({ limits: { minutes: 180, blockedDays: [] } }).openingReference, 180);
  const lower = decide({ disciplines: { ...base.disciplines, run: discipline('returning', 0) } });
  assert.equal(lower.openingReference, 180);
  assert.equal(lower.priority, 'run');
});
test('targets never come from aspirations or stale evidence', () => {
  const event = { name: 'Marathon', date: '2026-10-01', sports: ['run'], target: '2:15' };
  const result = { sport: 'run', date: dates.asOf, value: 300, method: 'run' };
  const q = decide({ event, results: [result] });
  assert.equal(q.disciplines.length, 1);
  assert.equal(q.disciplines[0].target.value, 300);
  assert.equal(q.focus, 'race-readiness');
  assert.equal(q.testCandidates.length, 0);
  assert.equal(
    decide({ event, results: [{ ...result, date: '2025-02-01' }] }).disciplines[0].target.kind,
    'effort',
  );
  const run = {
    ...discipline(),
    reference: { source: 'matched-training', samples: 4, date: dates.asOf, value: 340 },
  };
  assert.equal(decide({ event, disciplines: { run } }).disciplines[0].target.kind, 'context-only');
  assert.equal(
    decide({ event, sharedHistory: false, disciplines: { run } }).disciplines[0].target.kind,
    'effort',
  );
});

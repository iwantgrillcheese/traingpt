// From mobile: node --test tests/planCompletion.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (mod, file) => mod._compile(
  ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, file,
);
const { planCompletion } = require('../src/screens/planCompletion.ts');
const saved = { ok: true, planId: 'fixture-plan' };

test('confirmed warnings wait for the athlete instead of scheduling navigation', () => {
  for (const count of [1, 3]) {
    const result = planCompletion(true, { ...saved, validationWarnings: count });
    assert.equal(result.action, 'wait-for-athlete');
    assert.equal(result.delay, undefined);
    assert.match(result.message, count === 1 ? /1 warning\./ : /3 warnings\./);
  }
});

test('zero, missing and malformed counts preserve the original navigation delay', () => {
  for (const validationWarnings of [0, undefined, null, -1, 1.2, '3', true, [], {}, NaN, Infinity, 2 ** 53]) {
    assert.deepEqual(planCompletion(true, { ...saved, validationWarnings }), {
      action: 'auto-open', delay: 1600,
    });
  }
});

test('HTTP failures, rejected plans, offers and unconfirmed saves never open Schedule', () => {
  const warned = { ...saved, validationWarnings: 2 };
  assert.equal(planCompletion(false, warned).action, 'not-confirmed');
  for (const payload of [
    null, undefined, {}, { ...warned, ok: 'true' },
    { ...warned, ok: false, code: 'COACH_REVIEW' },
    { ...warned, ok: false, code: 'RACE_BUILD_GAP' },
    { ...warned, ok: false, code: 'BASELINE_REQUIRED' },
    { ...warned, planId: undefined }, { ...warned, planId: '  ' }, { ...warned, planId: 1 },
  ]) {
    assert.deepEqual(planCompletion(true, payload), { action: 'not-confirmed' });
  }
});

// SwimIQ's arithmetic, without a browser.
//
// The screen is only as honest as these rules: a time nobody signed is treated
// as a watch import, a watch import never becomes the personal best, a pair of
// near-identical rows is flagged instead of dropped, and no comparison hides the
// fact that the pool length is not recorded.
//
// Run:  node --test tests/swimiq.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// the file is a classic browser script; load it the way the page does
const code = readFileSync(new URL('../aquanex/js/swimiq.js', import.meta.url), 'utf8');
const sandbox = { module: { exports: {} }, window: {} };
new Function('module', 'window', code)(sandbox.module, sandbox.window);
const SwimIQ = sandbox.module.exports;
assert.ok(SwimIQ && typeof SwimIQ.analyze === 'function', 'swimiq.js must expose analyze');

const today = new Date('2026-12-27T10:00:00Z');

const mark = (over) => ({
  id: over.id || Math.random().toString(36).slice(2),
  stroke: 'free', distance_m: 100, seconds: 80, recorded_on: '2026-12-01',
  kind: 'trial', meet_name: null, recorded_by: 'coach-1', ...over,
});

test('the personal best is the fastest time a person entered', () => {
  const marks = [
    mark({ seconds: 95, recorded_on: '2026-11-01' }),
    mark({ seconds: 88, recorded_on: '2026-12-01' }),
    mark({ seconds: 70, recorded_on: '2026-12-10', recorded_by: null }),   // from a watch
  ];
  const a = SwimIQ.analyze(marks, { today });
  assert.equal(a.best.seconds, 88, 'the watch time must not become the best');
  assert.equal(a.reviewCount, 1);
  assert.equal(a.count, 3, 'the watch time is still counted and shown');
  assert.equal(a.rows.find((r) => r.seconds === 70).source, 'watch');
});

test('a time with no recorder is marked for review, not hidden', () => {
  const a = SwimIQ.analyze([mark({ recorded_by: null })], { today });
  assert.equal(a.rows[0].needsReview, true);
  assert.equal(a.rows[0].source, 'watch');
  assert.equal(a.best, null, 'nothing trusted means no best, not a guessed one');
});

test('two near-identical rows are flagged as duplicates and both stay', () => {
  const marks = [
    mark({ seconds: 90.0, recorded_on: '2026-12-05' }),
    mark({ seconds: 90.4, recorded_on: '2026-12-05' }),
    mark({ seconds: 91.5, recorded_on: '2026-12-05' }),   // more than a second apart: not a duplicate
  ];
  const a = SwimIQ.analyze(marks, { today });
  assert.equal(a.rows.length, 3);
  assert.equal(a.duplicateCount, 2);
  assert.equal(a.rows.filter((r) => r.duplicate).length, 2);
});

test('the last six months are compared with the six before, and say they are mixed', () => {
  const marks = [
    mark({ seconds: 100, recorded_on: '2026-02-01' }),   // older half year
    mark({ seconds: 95, recorded_on: '2026-09-01' }),    // last six months
  ];
  const a = SwimIQ.analyze(marks, { today });
  assert.equal(a.last6Count, 1);
  assert.equal(a.prev6Count, 1);
  assert.equal(a.comparison.length, 1);
  const c = a.comparison[0];
  assert.equal(c.last6, 95);
  assert.equal(c.prev6, 100);
  assert.equal(c.delta, -5, 'faster is negative');
  assert.equal(c.mixed, true, 'no pool length is recorded, so the comparison says so');
  assert.equal(a.poolLengthKnown, false);
});

test('the filters narrow the rows and the best together', () => {
  const marks = [
    mark({ stroke: 'free', distance_m: 100, seconds: 90 }),
    mark({ stroke: 'back', distance_m: 50, seconds: 45 }),
    mark({ stroke: 'free', distance_m: 50, seconds: 40 }),
  ];
  const a = SwimIQ.analyze(marks, { today, stroke: 'free', distance: 50 });
  assert.equal(a.count, 1);
  assert.equal(a.best.seconds, 40);
});

test('a time reads as a clock, not a decimal', () => {
  assert.equal(SwimIQ.clock(95.2), '1:35.20');
  assert.equal(SwimIQ.clock(45), '45.00');
  assert.equal(SwimIQ.clock(0), '—');
});

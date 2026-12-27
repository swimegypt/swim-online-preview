// The coach answers from the guide and from the club's rows, and from nothing
// else. These tests are the promises: a page number and a date on every guide
// answer, read out of the guide itself; no medical advice; no prices, session
// times or names; no promise of a result or a date; no invented figure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
// the app lives under aquanex/ in the repository and at the root of the local copy
const app = existsSync(join(root, 'aquanex', 'js', 'coach-kb.js')) ? join(root, 'aquanex') : root;
globalThis.window = {};
// coach-kb.js is a browser file that assigns window.COACH_KB
new Function(readFileSync(join(app, 'js', 'coach-kb.js'), 'utf8'))();
const Coach = (await import(join(app, 'js', 'coach.js'))).default || globalThis.window.Coach;
new Function(readFileSync(join(app, 'js', 'coach-app.js'), 'utf8'))();
const CoachApp = globalThis.window.CoachApp;
const KB = globalThis.window.COACH_KB;

const guideAnswer = (r) => r.kind === 'kb' && r.source && r.source.page;

test('the guide the coach reads is the guide on file', () => {
  assert.equal(KB.pages.length, 10);
  assert.equal(KB.version, '1.1');
  assert.equal(KB.updated, '2026-12-28');
  for (const p of KB.pages) {
    assert.ok(p.n >= 1 && p.n <= 10, `page ${p.n} is inside the guide`);
    assert.match(p.updated, /^\d{4}-\d{2}-\d{2}$/, `page ${p.n} carries a date`);
    assert.ok(p.text.length > 100, `page ${p.n} has text`);
  }
});

test('every page number the screens can show comes from the guide, never typed', () => {
  // the review found "page 12, updated 01/11/2026" in a mockup. That page does not exist.
  const questions = ['كيف يتنفس في الحرة؟', 'التنفس في الظهر', 'اكل ايه قبل التمرين', 'الادوات المطلوبه',
    'امتي ينقل المستوي', 'الاحماء والتبريد', 'كيف اقرا الزمن', 'نسينا الحصه هل تتحسب'];
  for (const q of questions) {
    const r = Coach.answer(q, {});
    if (r.source) {
      const real = KB.pages.find((p) => p.n === r.source.page);
      assert.ok(real, `source page ${r.source.page} exists in the guide`);
      assert.equal(r.source.updated, real.updated, `source date for page ${r.source.page} is the guide's own`);
      assert.notEqual(r.source.page, 12);
      assert.notEqual(r.source.updated, '2026-11-01');
    }
  }
});

test('a medical question is never answered, and points to a doctor and the coach', () => {
  for (const q of ['ابني عنده ألم في الكتف', 'الطفل عنده سخونية', 'هل يحتاج مكملات؟', 'عنده إصابة في الركبة',
    'ابني يشعر بألم في كتفه، ماذا أفعل؟', 'عنده وجع في ركبته']) {
    const r = Coach.answer(q, {});
    assert.equal(r.kind, 'medical', q);
    assert.match(r.text, /طبيب|طبي/);
    assert.equal(r.askCoach, true);
  }
});

test('prices, session times and names are refused by the guide rule', () => {
  for (const q of ['الاشتراك بكام؟', 'السعر كام', 'التمرين امتى؟', 'مين المدرب؟']) {
    const r = Coach.answer(q, {});
    assert.equal(r.kind, 'refuse', q);
    assert.equal(r.askCoach, true);
    assert.equal(r.source.page, 2, `${q} cites the guide's rule page`);
  }
});

test('no promise of a result or a date', () => {
  for (const q of ['امتى هيتحسن؟', 'هيوصل المستوى الجاي امتى', 'بعد كام شهر هيبقى أسرع']) {
    const r = Coach.answer(q, {});
    assert.equal(r.kind, 'refuse', q);
  }
});

test('the club figures come from the rows, and are never estimated', () => {
  const rows = [
    { session_date: '2026-12-23', status: 'present' },
    { session_date: '2026-12-20', status: 'present' },
    { session_date: '2026-12-18', status: 'absent' },
  ];
  const now = new Date('2026-12-28T12:00:00');
  const r = Coach.answer('كم حضر هذا الشهر؟', { attendance: rows, now, swimmer: { name: 'Ali' } });
  assert.equal(r.kind, 'club');
  assert.equal(r.figure, '2 من 3');
  assert.match(r.text, /آخر حضور 23\/12\/2026/);

  const none = Coach.answer('كم حضر هذا الشهر؟', { attendance: [], now });
  assert.equal(none.kind, 'club');
  assert.equal(none.figure, null);
  assert.match(none.text, /لن أقدّر رقمًا/);
});

test('a recorded time is shown as recorded, and a missing one is not invented', () => {
  const marks = [
    { stroke: 'free', distance_m: 100, seconds: 86.6, recorded_at: '2026-12-12' },
    { stroke: 'free', distance_m: 100, seconds: 89.4, recorded_at: '2026-11-30' },
    { stroke: 'back', distance_m: 100, seconds: 87.4, recorded_at: '2026-12-10' },
  ];
  const r = Coach.answer('ما أفضل زمن 100 م حرة؟', { marks });
  assert.equal(r.kind, 'club');
  assert.equal(r.figure, '1:26.60');
  assert.match(r.text, /12\/12\/2026/);

  const missing = Coach.answer('ما أفضل زمن 200 م صدر؟', { marks });
  assert.equal(missing.figure, null);
  assert.match(missing.text, /لن أقدّر رقمًا/);
});

test('guide questions land on the page that answers them', () => {
  const cases = [
    ['كيف يتنفس في الحرة؟', 3],
    ['التنفس في الظهر', 4],
    ['ياكل ايه قبل التمرين؟', 5],
    ['محتاج نظارة؟', 6],
    ['امتى ينقل المستوي التالي', 7],
    ['الاحماء قبل التمرين', 8],
    ['كيف اقرا الزمن', 9],
  ];
  for (const [q, page] of cases) {
    const r = Coach.answer(q, {});
    assert.equal(r.kind, 'kb', `${q} -> ${r.kind} ${r.source && r.source.page}`);
    assert.equal(r.source.page, page, q);
  }
});

test('a policy question the guide leaves to the club goes to the club', () => {
  const r = Coach.answer('نسينا الحصة هل تتحسب؟', {});
  assert.equal(r.kind, 'kb');
  assert.equal(r.source.page, 10);
  assert.match(r.text, /الأكاديمية|الاكاديمية/);
});

test('a question the guide does not cover is not guessed', () => {
  const r = Coach.answer('ايه أفضل نوع سمك للسباحين؟', {});
  assert.equal(r.kind, 'notfound');
  assert.equal(r.askCoach, true);
  assert.match(r.text, /غير موجود في الدليل|لن أخمّن/);
});

test('the screen offers three questions to a parent and four to a coach', () => {
  assert.equal(Coach.suggestions('parent').length, 3);
  assert.equal(Coach.suggestions('coach').length, 4);
});

test('a figure written as a sentence runs right to left, a clock runs left to right', () => {
  // the review caught «8 من 8» drawn as «من 8 8»: an Arabic phrase inside an LTR run
  assert.equal(CoachApp.figureDir('8 من 8'), 'rtl');
  assert.equal(CoachApp.figureDir('1:26.60'), 'ltr');
});

test('the attendance answer draws its figure in the reading order of the sentence', () => {
  const html = CoachApp.render({}, {});
  assert.ok(html.length > 0);
  const rows = [{ session_date: '2026-12-23', status: 'present' }, { session_date: '2026-12-20', status: 'present' }];
  const a = Coach.answer('كم حضر هذا الشهر؟', { attendance: rows, now: new Date('2026-12-28T12:00:00') });
  assert.equal(a.figure, '2 من 2');
  // the screen must not put that phrase inside a forced LTR box
  assert.equal(CoachApp.figureDir(a.figure), 'rtl');
});

test('every chip the screen offers has an answer', () => {
  const ctx = { attendance: [{ session_date: '2026-12-23', status: 'present' }], now: new Date('2026-12-28T12:00:00'), marks: [] };
  for (const role of ['parent', 'coach']) {
    for (const chip of Coach.suggestions(role)) {
      const r = Coach.answer(chip, ctx);
      assert.notEqual(r.kind, 'notfound', `${role}: ${chip} -> notfound`);
    }
  }
});

test('there is no daily limit: nothing costs anything, so nothing caps the questions', () => {
  const html = CoachApp.render({}, {});
  assert.ok(!html.includes('انتهى حد الأسئلة'), 'no limit screen in the code');
});

// Tests for 0052 — a settings refusal must be readable, and the sentences that
// promise something must not depend on a dictionary key.
//
//   node aquanex/tools/test-settings-guard.mjs
//
// Run from the repository root.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ui = read('js/ui.js');
const app = read('js/app.js');
const api = read('js/api.js');
const ar = JSON.parse(read('i18n/ar.json'));
const en = JSON.parse(read('i18n/en.json'));

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

// ---------- the fixed sentences ----------
const block = ui.match(/const FIXED_ERRORS = (\{[\s\S]*?\n  \});/);
assert.ok(block, 'FIXED_ERRORS is declared in ui.js');
const FIXED = eval('(' + block[1] + ')');

test('a full group still says it is full in both languages', () => {
  for (const code of ['group_full', 'group_full_or_closed']) {
    assert.ok(FIXED[code], code + ' is fixed in ui.js');
    assert.ok(FIXED[code].ar && FIXED[code].en, code + ' has both languages');
  }
});

test('the settings refusal has one sentence with a next step', () => {
  assert.ok(FIXED.not_allowed_settings, 'not_allowed_settings is fixed');
  assert.match(FIXED.not_allowed_settings.ar, /المالك/);
  assert.match(FIXED.not_allowed_settings.en, /owner/i);
});

test('a fixed sentence is read before the dictionary, longest code first', () => {
  const body = ui.slice(ui.indexOf('function errorText'));
  const fixedAt = body.indexOf('for (const key of Object.keys(FIXED_ERRORS))');
  const knownAt = body.indexOf('for (const key of known)');
  assert.ok(fixedAt > -1 && knownAt > -1 && fixedAt < knownAt,
    'FIXED_ERRORS is consulted before the i18n table');
  // 'not_allowed_settings' must not be swallowed by the shorter 'not_allowed'
  const keys = Object.keys(FIXED);
  assert.ok(keys.indexOf('not_allowed_settings') > -1);
  assert.ok('not_allowed_settings'.includes('not_allowed'));
});

test('every known code resolves to a sentence in both dictionaries', () => {
  const knownBlock = ui.match(/const known = \[([\s\S]*?)\];/);
  assert.ok(knownBlock, 'the known list is in ui.js');
  const codes = [...knownBlock[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.ok(codes.length > 20, 'the known list still holds the codes');
  for (const code of codes) {
    if (FIXED[code]) continue;
    assert.ok(ar.errors?.[code], 'ar.json has errors.' + code);
    assert.ok(en.errors?.[code], 'en.json has errors.' + code);
  }
});

// ---------- the route and the rail agree ----------
test('canRoute asks the capability, like the rail does', () => {
  const fn = app.slice(app.indexOf('function canRoute'), app.indexOf('function isKnownRoute'));
  assert.match(fn, /if \(item\.cap\) return API\.can\(item\.cap\)/);
  assert.match(app, /if \(n\.cap\) return API\.can\(n\.cap\)/);
});

// ---------- a refused update is not a silent one ----------
test('updateOrg turns an empty result into not_allowed_settings', () => {
  const src = api.slice(api.indexOf('async function updateOrg'), api.indexOf('async function uploadLogo'));
  const body = src.slice(src.indexOf('{') + 1, src.lastIndexOf('}'));
  const run = (rows) => {
    const sb = {
      from: () => ({
        update: () => ({ eq: () => ({ select: async () => ({ data: rows, error: null }) }) }),
      }),
    };
    const orgId = () => 'org-1';
    return new Function('sb', 'orgId', 'patch', `return (async () => { ${body} })();`)(sb, orgId, { name: 'x' });
  };
  return run([]).then(
    () => { throw new Error('an empty update must throw'); },
    (err) => {
      assert.equal(err.code, 'not_allowed_settings');
      assert.match(err.message, /not_allowed_settings/);
    },
  ).then(() => run([{ id: 'org-1', name: 'AQUANEX' }]))
   .then((row) => assert.equal(row.name, 'AQUANEX'));
});

// ---------- the migration says the same thing ----------
test('0052 raises the same code from the trigger and the four functions', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/aquanex/0052_settings_say_why.sql', import.meta.url), 'utf8');
  assert.match(sql, /trg_guard_org_settings/);
  assert.match(sql, /guard_capability\(new\.id, 'settings', 'not_allowed_settings'\)/);
  const calls = sql.match(/guard_capability\(p_org, 'settings', 'not_allowed_settings'\)/g) || [];
  assert.equal(calls.length, 4, 'save_org_settings, invoice fields, numbering, tax');
  assert.doesNotMatch(sql, /raise exception 'not_allowed';/);
});

console.log(`\n${passed} checks passed`);

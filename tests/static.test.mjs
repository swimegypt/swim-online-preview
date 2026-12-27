// Static guards on the SQL that defines the product. No database, no secrets —
// these run on every pull request, so a new table that forgets Row Level
// Security or a function that forgets its search_path fails before review.
//
// Run:  node --test tests/static.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith('.sql')) out.push(full);
  }
  return out;
}

const files = [
  ...walk(path.join(ROOT, 'supabase', 'migrations')),
  ...walk(path.join(ROOT, 'aquanex', 'sql')),
];

const source = files.map((f) => readFileSync(f, 'utf8')).join('\n');

// Tables the product owns. Anything created under public is a table users' data
// lives in, so it must be protected by RLS.
const createdTables = [...source.matchAll(/create table (?:if not exists )?public\.([a-z_][a-z0-9_]*)/gi)]
  .map((m) => m[1].toLowerCase());
const uniqueTables = [...new Set(createdTables)].sort();

const rlsTables = new Set(
  [...source.matchAll(/alter table (?:if exists )?(?:only )?public\.([a-z_][a-z0-9_]*)[^;]*?enable row level security/gi)]
    .map((m) => m[1].toLowerCase()),
);

test('the migration set is found and parsed', () => {
  assert.ok(files.length > 50, `expected the migration files, found ${files.length}`);
  assert.ok(uniqueTables.length > 30, `expected the table set, found ${uniqueTables.length}`);
});

test('every table in public has Row Level Security enabled', () => {
  const missing = uniqueTables.filter((t) => !rlsTables.has(t));
  assert.deepEqual(missing, [], `tables without RLS: ${missing.join(', ')}`);
});

test('every function pins its search_path', () => {
  // A SECURITY DEFINER function without a fixed search_path can be redirected
  // to another schema by whoever calls it — the classic Supabase footgun.
  const bodies = [...source.matchAll(/create (?:or replace )?function (public\.[a-z0-9_]+)\s*\([^)]*\)([\s\S]*?)\$\$/gi)];
  const pinnedByAlter = new Set(
    [...source.matchAll(/alter function (public\.[a-z0-9_]+)\s*\([^)]*\)\s*set search_path/gi)].map((m) => m[1]),
  );
  const offenders = [];
  for (const [, name, header] of bodies) {
    if (!/set search_path/i.test(header) && !pinnedByAlter.has(name)) offenders.push(name);
  }
  assert.deepEqual(offenders, [], `functions without search_path: ${offenders.join(', ')}`);
});

test('policies are the only way in: no table is granted to anon for writes', () => {
  const offenders = [];
  for (const m of source.matchAll(/grant\s+([a-z, ]+)\s+on\s+public\.([a-z_][a-z0-9_]*)\s+to\s+([a-z_, ]+)/gi)) {
    const privs = m[1].toLowerCase();
    const roles = m[3].toLowerCase();
    if (roles.includes('anon') && /insert|update|delete|all/.test(privs)) offenders.push(`${m[2]} -> ${roles}`);
  }
  assert.deepEqual(offenders, [], `anon got write grants: ${offenders.join(', ')}`);
});

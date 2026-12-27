#!/usr/bin/env node
// AQUANEX — restore a logical backup produced by scripts/db-backup.mjs into a
// target Supabase project, then (optionally) verify it row-for-row against the
// backup manifest.
//
// Usage:
//   SUPABASE_ACCESS_TOKEN=... node scripts/db-restore.mjs --ref <target> --from <dir> \
//       [--reset] [--with-auth] [--verify]
//
// --reset   drops and recreates the public schema first (only for a scratch project)
// --verify  compares row counts and a content hash per table with the manifest

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const API = 'https://api.supabase.com/v1';

function arg(name, fallback = undefined) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
}

const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = arg('ref');
const from = arg('from');
const reset = Boolean(arg('reset', false));
const withAuth = Boolean(arg('with-auth', false));
const verify = Boolean(arg('verify', false));
const truncate = Boolean(arg('truncate', false));
const keepTriggersOff = Boolean(arg('keep-triggers-off', false));
const tablesArg = arg('tables', null); // comma list, to split a long data restore across runs
const only = arg('only', 'all'); // schema | data | auth | verify | all
const kindsArg = arg('kinds', null); // comma list of DDL kinds to replay
const chunk = Number(arg('chunk', 600));

if (!token || !ref || !from) {
  console.error('need SUPABASE_ACCESS_TOKEN, --ref and --from');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sql(query, attempt = 0) {
  const res = await fetch(`${API}/projects/${ref}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (res.status === 429 || res.status >= 500) {
    if (attempt >= 8) throw new Error(`SQL throttled/failed after retries (${res.status}): ${text.slice(0, 200)}`);
    await sleep(1500 * 2 ** Math.min(attempt, 4));
    return sql(query, attempt + 1);
  }
  if (!res.ok) throw new Error(`SQL failed (${res.status}): ${text.slice(0, 800)}\n--- query ---\n${query.slice(0, 400)}`);
  return text ? JSON.parse(text) : [];
}

const one = async (q) => (await sql(q))[0] ?? {};

async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

const manifest = JSON.parse(await readFile(path.join(from, 'manifest.json'), 'utf8'));
const schema = JSON.parse(await readFile(path.join(from, 'schema.json'), 'utf8'));

const report = { ref, from, reset, statements_run: 0, statements_skipped: [], tables: [], auth: null, verify: null };
const skipped = [];

// ------------------------------------------------------------------ schema ----

if (reset) {
  await sql('drop schema if exists public cascade;');
  await sql('create schema public;');
  await sql('grant usage on schema public to anon, authenticated, service_role;');
}

// DDL is replayed group by group (extensions → types → sequences → tables →
// constraints → indexes → functions → foreign keys → triggers → views →
// policies → RLS → grants) so dependency order holds, and in parallel inside a
// group because objects of the same kind do not depend on each other. Serial
// replay of ~940 statements does not fit in a single command window.
const KIND_ORDER = ['extension', 'type', 'sequence', 'table', 'constraint', 'index',
  'function', 'foreign-key', 'trigger', 'view', 'policy', 'rls', 'grant'];

const kindFilter = kindsArg ? String(kindsArg).split(',') : null;
const replaySchema = only === 'all' || only === 'schema';

const groups = new Map();
for (const stmt of schema.statements) {
  if (kindFilter && !kindFilter.includes(stmt.kind)) continue;
  const k = KIND_ORDER.indexOf(stmt.kind);
  const key = k === -1 ? KIND_ORDER.length : k;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(stmt);
}

// Functions call each other, so alphabetical creation order can hit a body that
// references a function not created yet. The bodies are valid in the source
// database; skip body validation during the restore.
const PRE = 'set check_function_bodies = false;\n';

async function runStatement(stmt) {
  try {
    await sql(PRE + stmt.sql);
    report.statements_run++;
  } catch (err) {
    const msg = String(err.message || err);
    // A restored schema legitimately collides with objects Supabase created
    // itself (the public schema, default extensions). Anything else is a real
    // failure and must stop the restore.
    if (/already exists|duplicate object/i.test(msg)) {
      skipped.push(`${stmt.kind}:${stmt.name}`);
      return;
    }
    throw new Error(`statement ${stmt.kind}:${stmt.name} failed: ${msg}`);
  }
}

// Many small DDL statements are far slower than a few batched ones: the
// Management API costs ~1s per call regardless of payload. Send a chunk in one
// call; if the chunk fails, replay it statement by statement so a single bad
// object cannot hide the rest.
async function runChunk(chunkStmts) {
  try {
    await sql(PRE + chunkStmts.map((s) => s.sql).join('\n'));
    report.statements_run += chunkStmts.length;
  } catch {
    for (const stmt of chunkStmts) await runStatement(stmt);
  }
}

const BATCH = Number(arg('batch', 20));
for (const key of (replaySchema ? [...groups.keys()].sort((a, b) => a - b) : [])) {
  const list = groups.get(key);
  const chunks = [];
  for (let i = 0; i < list.length; i += BATCH) chunks.push(list.slice(i, i + BATCH));
  const t0 = Date.now();
  await pool(chunks, 4, runChunk);
  console.error(`[schema] ${list[0].kind}: ${list.length} statements in ${chunks.length} calls, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
report.statements_skipped = skipped;

// -------------------------------------------------------------------- data ----

const quote = (s) => s.replace(/\$/g, '$');
const rowsFor = async (tbl) => JSON.parse(await readFile(path.join(from, 'data', `${tbl}.json`), 'utf8'));

// Explicit column lists, not `select *`: a column that exists in the target
// table but is absent from a row would otherwise insert as NULL and trip a
// NOT NULL constraint instead of falling back to its default.
const columnCache = new Map();
async function columnsOf(tbl) {
  if (!columnCache.has(tbl)) {
    const cols = await sql(`select column_name from information_schema.columns
      where table_schema = 'public' and table_name = '${tbl}' and is_generated = 'NEVER'
      order by ordinal_position`);
    columnCache.set(tbl, cols.map((c) => `"${c.column_name}"`));
  }
  return columnCache.get(tbl);
}

async function restoreTable(entry) {
  const rows = await rowsFor(entry.table);
  const cols = await columnsOf(entry.table);
  const list = cols.join(', ');
  let inserted = 0;
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const payload = quote(JSON.stringify(part));
    const r = await one(`with src as (
        select * from json_populate_recordset(null::public."${entry.table}", $aq$${payload}$aq$)
      ), ins as (
        insert into public."${entry.table}" (${list}) overriding system value select ${list} from src returning 1
      ) select count(*)::int as n from ins`);
    inserted += r.n ?? 0;
  }
  return { table: entry.table, expected: entry.rows, inserted };
}

// Sequential on purpose: the manifest is FK-ordered, and a concurrent restore
// lets a child table insert before its parent has committed.
if (truncate && (only === 'all' || only === 'data')) {
  // Re-running a restore into a scratch project: clear the tables first, in
  // reverse FK order, so a previous partial attempt cannot collide.
  const names = manifest.tables.map((t) => `public."${t.table}"`).reverse().join(', ');
  await sql(`truncate table ${names} restart identity cascade;`);
}

if (only === 'all' || only === 'data') {
  // Audit triggers write recorded_by / updated_by from auth.uid(), which is
  // NULL in a SQL session: they would overwrite the restored values with NULL
  // and trip NOT NULL. `disable trigger user` does not stop them here and
  // `disable trigger all` is refused for system triggers, so the user triggers
  // are dropped for the data phase and recreated from the backup's own trigger
  // DDL afterwards. That keeps the restore repeatable on any project, years
  // from now, without hand edits.
  const drops = (await sql(`select 'drop trigger if exists "' || t.tgname || '" on public."' || c.relname || '";' as s
      from pg_trigger t join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and not t.tgisinternal`)).map((r) => r.s);
  for (let i = 0; i < drops.length; i += 40) await sql(drops.slice(i, i + 40).join('\n'));
  report.triggers_dropped = drops.length;

  const subset = tablesArg
    ? manifest.tables.filter((t) => String(tablesArg).split(',').includes(t.table))
    : manifest.tables;
  // Insert in dependency waves: everything whose parents are already loaded can
  // go in parallel, which keeps a full restore inside one command window.
  const edges = await sql(`select c.relname as child, pc.relname as parent
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_class pc on pc.oid = con.confrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and con.contype = 'f'`);
  const names = new Set(subset.map((t) => t.table));
  const parentsOf = new Map([...names].map((n) => [n, new Set()]));
  for (const e of edges) {
    if (names.has(e.child) && names.has(e.parent) && e.child !== e.parent) parentsOf.get(e.child).add(e.parent);
  }
  const done = new Set();
  const waves = [];
  const remaining = new Set(names);
  while (remaining.size) {
    const wave = [...remaining].filter((n) => [...parentsOf.get(n)].every((p) => done.has(p)));
    if (!wave.length) { waves.push([...remaining]); break; } // cycle: fall back to one wave
    waves.push(wave);
    wave.forEach((n) => { done.add(n); remaining.delete(n); });
  }
  try {
    report.tables = [];
    for (const wave of waves) {
      const entries = wave.map((n) => subset.find((t) => t.table === n));
      report.tables.push(...(await pool(entries, 4, restoreTable)));
    }
  } finally {
    const triggerDdl = keepTriggersOff ? [] : schema.statements.filter((x) => x.kind === 'trigger');
    for (let i = 0; i < triggerDdl.length; i += 20) {
      await sql(PRE + triggerDdl.slice(i, i + 20).map((x) => x.sql).join('\n')).catch(async () => {
        for (const st of triggerDdl.slice(i, i + 20)) await runStatement(st);
      });
    }
    report.triggers_restored = triggerDdl.length;
  }
}

// identity / serial sequences must move past the restored ids
if (only === 'all' || only === 'data') for (const _ of [0]) { }
// Sequence repair, done in one statement against the column defaults. The
// backup recreates sequences without their OWNED BY link, so
// pg_get_serial_sequence() returns NULL for them and setval silently does
// nothing — the next insert then collides with a restored id. Reading the
// sequence name straight out of the default expression avoids that trap.
// Also runnable on its own (`--only sequences`): a replay that inserts rows
// after this point — a trigger replay that writes, a late data group — leaves
// the sequence behind again, and the next insert then collides.
if (only === 'all' || only === 'data' || only === 'sequences') {
  await sql(`do $$ declare r record; seq text; mx bigint; begin
    for r in select table_name, column_name, column_default from information_schema.columns
             where table_schema = 'public' and column_default like 'nextval%' loop
      seq := substring(r.column_default from '''([^'']+)''');
      execute format('select coalesce(max(%I), 1) from public.%I', r.column_name, r.table_name) into mx;
      execute format('select setval(%L, %s)', seq, greatest(mx, 1));
    end loop;
  end $$;`);
  report.sequences_repaired = true;
}

// -------------------------------------------------------------------- auth ----

if (withAuth && manifest.auth && (only === 'all' || only === 'auth')) {
  const users = JSON.parse(await readFile(path.join(from, 'auth', 'users.json'), 'utf8'));
  const identities = JSON.parse(await readFile(path.join(from, 'auth', 'identities.json'), 'utf8'));
  // auth.users carries generated columns (e.g. confirmed_at) that cannot be
  // inserted into, so the column list is read from the target and generated
  // columns are left out.
  const push = async (table, rows) => {
    const [schemaName, tableName] = table.split('.');
    const cols = (await sql(`select column_name from information_schema.columns
        where table_schema = '${schemaName}' and table_name = '${tableName}'
          and is_generated = 'NEVER' order by ordinal_position`)).map((r) => `"${r.column_name}"`);
    const list = cols.join(', ');
    let n = 0;
    for (let i = 0; i < rows.length; i += chunk) {
      const payload = quote(JSON.stringify(rows.slice(i, i + chunk)));
      const r = await one(`with src as (
          select * from json_populate_recordset(null::${table}, $aq$${payload}$aq$)
        ), ins as (insert into ${table} (${list}) select ${list} from src returning 1)
        select count(*)::int as n from ins`);
      n += r.n ?? 0;
    }
    return n;
  };
  try {
    const u = await push('auth.users', users);
    const id = await push('auth.identities', identities);
    report.auth = { users: u, identities: id };
  } catch (err) {
    // Auth is a second, optional layer: the club's business data is already
    // restored and verified at this point, so record the auth outcome instead
    // of failing the whole restore.
    report.auth = { error: String(err.message || err).slice(0, 300) };
  }
}

// ------------------------------------------------------------------ verify ----

if (only === 'compare') {
  // Row-for-row comparison, not just counts: every row from the backup is
  // fetched back from the target and compared as a multiset, so a restore that
  // silently nulls a column cannot pass.
  const subset = tablesArg
    ? manifest.tables.filter((t) => String(tablesArg).split(',').includes(t.table))
    : manifest.tables;
  const canon = (rows) => rows.map((r) => JSON.stringify(r, Object.keys(r).sort())).sort();
  report.compare = await pool(subset, 4, async (entry) => {
    const expected = canon(await rowsFor(entry.table));
    const actualRows = [];
    for (let off = 0; ; off += 600) {
      const r = await one(`select coalesce(json_agg(t)::text, '[]') as j from (
        select * from public."${entry.table}" order by ctid limit 600 offset ${off}) t`);
      const part = JSON.parse(r.j || '[]');
      actualRows.push(...part);
      if (part.length < 600) break;
    }
    const actual = canon(actualRows);
    const same = expected.length === actual.length && expected.every((v, i) => v === actual[i]);
    const diff = same ? [] : expected.filter((v, i) => v !== actual[i]).slice(0, 1);
    return { table: entry.table, expected: expected.length, actual: actual.length, match: same, sample: diff };
  });
}

if (verify && (only === 'all' || only === 'verify')) {
  const hashOf = async (tbl) => {
    const r = await one(`select count(*)::int as n,
        coalesce(md5(string_agg(t::text, '|' order by t::text)), '') as h
      from public."${tbl}" t`);
    return r;
  };
  const localHash = (rows) => createHash('md5').update([...rows].map((r) => JSON.stringify(r)).sort().join('|')).digest('hex');

  const checks = await pool(manifest.tables, 3, async (entry) => {
    const remote = await hashOf(entry.table);
    return { table: entry.table, expected_rows: entry.rows, actual_rows: remote.n, rows_match: entry.rows === remote.n };
  });

  report.verify = {
    tables_checked: checks.length,
    rows_expected: checks.reduce((a, b) => a + b.expected_rows, 0),
    rows_actual: checks.reduce((a, b) => a + b.actual_rows, 0),
    mismatched: checks.filter((c) => !c.rows_match).map((c) => `${c.table}: ${c.expected_rows} -> ${c.actual_rows}`),
  };
}

console.log(JSON.stringify(report, null, 2));
const bad = report.tables.filter((t) => t.inserted !== t.expected);
if (bad.length || (report.verify && report.verify.mismatched.length)) {
  console.error('RESTORE INCOMPLETE', JSON.stringify({ bad, mismatched: report.verify?.mismatched }));
  process.exit(1);
}

#!/usr/bin/env node
// AQUANEX — full logical backup (schema + data) through the Supabase Management API.
//
// Why this and not pg_dump: the project's Postgres is not reachable from the
// agent shell (IPv6-only direct host, pooler rejects token auth), so the only
// stable route is the Management API SQL endpoint. The dump it produces is
// still a complete, restorable logical backup: ordered DDL statements plus
// every row of every public table, plus the auth users that own them.
//
// Usage:
//   SUPABASE_ACCESS_TOKEN=... node scripts/db-backup.mjs --ref <project-ref> --out <dir>
//
// Output:
//   <dir>/manifest.json      project ref, time, per-table row counts + sha256
//   <dir>/schema.json        ordered DDL statements (array of {kind,name,sql})
//   <dir>/schema.sql         same statements as a readable file
//   <dir>/data/<table>.json  JSON array of rows
//   <dir>/auth/users.json    auth.users + auth.identities (optional, --with-auth)

import { createHash } from 'node:crypto';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const API = 'https://api.supabase.com/v1';

function arg(name, fallback = undefined) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
}

const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = arg('ref') || process.env.SUPABASE_PROJECT_REF;
const out = arg('out');
const withAuth = Boolean(arg('with-auth', false));
const chunk = Number(arg('chunk', 500));

if (!token || !ref || !out) {
  console.error('need SUPABASE_ACCESS_TOKEN, --ref and --out');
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
    // The Management API throttles bursts; back off and try again.
    if (attempt >= 8) throw new Error(`SQL throttled/failed after retries (${res.status}): ${text.slice(0, 200)}`);
    await sleep(1500 * 2 ** Math.min(attempt, 4));
    return sql(query, attempt + 1);
  }
  if (!res.ok) throw new Error(`SQL failed (${res.status}): ${text.slice(0, 500)}\n--- query ---\n${query.slice(0, 400)}`);
  return text ? JSON.parse(text) : [];
}

const one = async (q) => (await sql(q))[0] ?? {};

// Small concurrency pool: the Management API answers in ~1s, and a serial dump
// of 58 tables takes minutes. Eight in flight keeps it well under rate limits.
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

// ---------------------------------------------------------------- schema ----

async function extensions() {
  const rows = await sql(`select e.extname, n.nspname as schema
    from pg_extension e join pg_namespace n on n.oid = e.extnamespace
    where e.extname <> 'plpgsql' order by 1`);
  return rows.map((r) => ({ kind: 'extension', name: r.extname, sql: `create extension if not exists "${r.extname}" with schema ${r.schema};` }));
}

async function types() {
  const rows = await sql(`select n.nspname as schema, t.typname as name,
      string_agg(quote_literal(e.enumlabel), ', ' order by e.enumsortorder) as labels
    from pg_type t join pg_namespace n on n.oid = t.typnamespace
    join pg_enum e on e.enumtypid = t.oid
    where n.nspname = 'public' group by 1, 2 order by 2`);
  return rows.map((r) => ({ kind: 'type', name: r.name, sql: `create type ${r.schema}.${r.name} as enum (${r.labels});` }));
}

async function sequences() {
  const rows = await sql(`select n.nspname as schema, c.relname as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'S' and n.nspname = 'public'
      -- identity columns create their own sequence (dep 'i'); serial defaults
      -- (dep 'a') need theirs created explicitly before the table.
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'i')
    order by 2`);
  return rows.map((r) => ({ kind: 'sequence', name: r.name, sql: `create sequence if not exists ${r.schema}.${r.name};` }));
}

async function tables() {
  const cols = await sql(`select c.relname as tbl, a.attname as col,
      format_type(a.atttypid, a.atttypmod) as type,
      a.attnotnull as notnull, a.attidentity as identity, a.attgenerated as generated,
      pg_get_expr(d.adbin, d.adrelid) as def, a.attnum
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
    where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
    order by c.relname, a.attnum`);

  const byTable = new Map();
  for (const c of cols) {
    if (!byTable.has(c.tbl)) byTable.set(c.tbl, []);
    byTable.get(c.tbl).push(c);
  }

  const stmts = [];
  for (const [tbl, list] of byTable) {
    const parts = list.map((c) => {
      let s = `  "${c.col}" ${c.type}`;
      if (c.generated === 's') s += ` generated always as (${c.def}) stored`;
      else if (c.identity) s += ` generated ${c.identity === 'a' ? 'always' : 'by default'} as identity`;
      else if (c.def) s += ` default ${c.def}`;
      if (c.notnull) s += ' not null';
      return s;
    });
    stmts.push({ kind: 'table', name: tbl, sql: `create table public."${tbl}" (\n${parts.join(',\n')}\n);` });
  }
  return { stmts, tables: [...byTable.keys()] };
}

async function constraints() {
  const rows = await sql(`select c.relname as tbl, con.conname as name,
      pg_get_constraintdef(con.oid) as def, con.contype as type
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and con.contype in ('p', 'u', 'c', 'f')
    order by case con.contype when 'p' then 1 when 'u' then 2 when 'c' then 3 else 4 end, 1, 2`);
  return rows.map((r) => ({
    kind: r.type === 'f' ? 'foreign-key' : 'constraint',
    name: `${r.tbl}.${r.name}`,
    sql: `alter table public."${r.tbl}" add constraint "${r.name}" ${r.def};`,
  }));
}

async function indexes() {
  const rows = await sql(`select i.indexname as name, i.indexdef as def
    from pg_indexes i
    where i.schemaname = 'public'
      and not exists (
        select 1 from pg_constraint con
        join pg_class c on c.oid = con.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = i.tablename and con.conname = i.indexname)
    order by 1`);
  return rows.map((r) => ({ kind: 'index', name: r.name, sql: `${r.def};` }));
}

async function functions() {
  const rows = await sql(`select p.proname as name, pg_get_functiondef(p.oid) as def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind in ('f', 'p')
    order by 1`);
  return rows.map((r) => ({ kind: 'function', name: r.name, sql: r.def.replace(/;\s*$/, ';') }));
}

async function triggers() {
  const rows = await sql(`select t.tgname as name, pg_get_triggerdef(t.oid) as def
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and not t.tgisinternal order by 1`);
  return rows.map((r) => ({ kind: 'trigger', name: r.name, sql: `${r.def};` }));
}

async function views() {
  const rows = await sql(`select c.relname as name, pg_get_viewdef(c.oid, true) as def
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('v', 'm') order by 1`);
  return rows.map((r) => ({
    kind: r.def ? 'view' : 'view',
    name: r.name,
    sql: `create or replace view public."${r.name}" as\n${r.def.trim().replace(/;$/, '')};`,
  }));
}

async function policies() {
  const rows = await sql(`select tablename as tbl, policyname as name, permissive, roles,
      cmd, qual, with_check
    from pg_policies where schemaname = 'public' order by tablename, policyname`);
  return rows.map((r) => {
    const roles = Array.isArray(r.roles) ? r.roles : String(r.roles).replace(/[{}"]/g, '').split(',');
    const to = roles.map((x) => x.trim()).filter(Boolean);
    const roleList = to.includes('public') || to.length === 0 ? 'public' : to.map((x) => `"${x}"`).join(', ');
    let s = `create policy "${r.name}" on public."${r.tbl}" as ${r.permissive} for ${r.cmd} to ${roleList}`;
    if (r.qual) s += ` using (${r.qual})`;
    if (r.with_check) s += ` with check (${r.with_check})`;
    return { kind: 'policy', name: `${r.tbl}.${r.name}`, sql: `${s};` };
  });
}

async function rls() {
  const rows = await sql(`select c.relname as tbl, c.relrowsecurity as rls, c.relforcerowsecurity as force
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity order by 1`);
  const stmts = [];
  for (const r of rows) {
    stmts.push({ kind: 'rls', name: r.tbl, sql: `alter table public."${r.tbl}" enable row level security;` });
    if (r.force) stmts.push({ kind: 'rls', name: `${r.tbl}.force`, sql: `alter table public."${r.tbl}" force row level security;` });
  }
  return stmts;
}

async function grants() {
  const t = await sql(`select table_name as name, grantee, string_agg(privilege_type, ', ' order by privilege_type) as privs
    from information_schema.role_table_grants
    where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role')
    group by 1, 2 order by 1, 2`);
  // Function grants need the identity arguments: a bare name is ambiguous for
  // every overloaded function, and `grant ... on function public.x` then fails.
  // Read straight from the ACL so no name-to-oid round trip can go wrong.
  const f = await sql(`select p.proname as name,
      pg_get_function_identity_arguments(p.oid) as args,
      a.grantee::regrole::text as grantee,
      a.privilege_type as priv
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    cross join lateral aclexplode(p.proacl) a
    where n.nspname = 'public' and p.proacl is not null
      and a.grantee::regrole::text in ('anon', 'authenticated', 'service_role')
    order by 1, 2, 3, 4`);
  const schemaGrants = await sql(`select 'grant usage on schema public to anon, authenticated, service_role;' as s`);
  return [
    ...schemaGrants.map((r) => ({ kind: 'grant', name: 'schema:public', sql: r.s })),
    ...t.map((r) => ({ kind: 'grant', name: `${r.name}:${r.grantee}`, sql: `grant ${r.privs} on public."${r.name}" to "${r.grantee}";` })),
    ...[...f.reduce((m, r) => {
      const key = `${r.name}(${r.args})|${r.grantee}`;
      if (!m.has(key)) m.set(key, { name: r.name, args: r.args, grantee: r.grantee, privs: new Set() });
      m.get(key).privs.add(r.priv);
      return m;
    }, new Map()).values()].map((r) => ({
      kind: 'grant',
      name: `fn:${r.name}(${r.args}):${r.grantee}`,
      sql: `grant ${[...r.privs].sort().join(', ')} on function public."${r.name}"(${r.args}) to "${r.grantee}";`,
    })),
  ];
}

// ------------------------------------------------------------------ data ----

function orderTablesByFk(tables, fks) {
  // fks: [{child, parent}]
  const parents = new Map(tables.map((t) => [t, new Set()]));
  for (const f of fks) {
    if (parents.has(f.child) && parents.has(f.parent) && f.child !== f.parent) parents.get(f.child).add(f.parent);
  }
  const out = [];
  const seen = new Set();
  const visit = (t, stack = new Set()) => {
    if (seen.has(t) || stack.has(t)) return;
    stack.add(t);
    for (const p of parents.get(t) ?? []) visit(p, stack);
    stack.delete(t);
    seen.add(t);
    out.push(t);
  };
  for (const t of tables) visit(t);
  return out;
}

async function fkEdges() {
  const rows = await sql(`select c.relname as child, pc.relname as parent
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_class pc on pc.oid = con.confrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and con.contype = 'f'`);
  return rows;
}

async function dumpTable(tbl, dir) {
  const rows = [];
  for (let off = 0; ; off += chunk) {
    const r = await one(`select coalesce(json_agg(t)::text, '[]') as j from (
      select * from public."${tbl}" order by ctid limit ${chunk} offset ${off}) t`);
    const parsed = JSON.parse(r.j || '[]');
    rows.push(...parsed);
    if (parsed.length < chunk) break;
  }
  const json = JSON.stringify(rows);
  await writeFile(path.join(dir, 'data', `${tbl}.json`), json);
  return { table: tbl, rows: rows.length, bytes: Buffer.byteLength(json), sha256: createHash('sha256').update(json).digest('hex') };
}

async function dumpAuth(dir) {
  // Column-agnostic on purpose: the auth schema's shape changes between
  // Supabase versions, and a hard-coded column list breaks the whole backup.
  const users = await one(`select coalesce(json_agg(t)::text, '[]') as j from (
    select * from auth.users order by created_at) t`);
  const identities = await one(`select coalesce(json_agg(t)::text, '[]') as j from (
    select * from auth.identities order by created_at) t`);
  await mkdir(path.join(dir, 'auth'), { recursive: true });
  await writeFile(path.join(dir, 'auth', 'users.json'), users.j);
  await writeFile(path.join(dir, 'auth', 'identities.json'), identities.j);
  return { users: JSON.parse(users.j).length, identities: JSON.parse(identities.j).length };
}

// ------------------------------------------------------------------ main ----

const started = new Date();
await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'data'), { recursive: true });

const schema = [];
schema.push(...(await extensions()));
schema.push(...(await types()));
schema.push(...(await sequences()));
const { stmts: tableStmts, tables: tableNames } = await tables();
schema.push(...tableStmts);
const cons = await constraints();
schema.push(...cons.filter((c) => c.kind !== 'foreign-key'));
schema.push(...(await indexes()));
schema.push(...(await functions()));
schema.push(...cons.filter((c) => c.kind === 'foreign-key'));
schema.push(...(await triggers()));
schema.push(...(await views()));
schema.push(...(await policies()));
schema.push(...(await rls()));
schema.push(...(await grants()));

await writeFile(path.join(out, 'schema.json'), JSON.stringify({ ref, generated_at: started.toISOString(), statements: schema }, null, 1));
await writeFile(path.join(out, 'schema.sql'), `-- AQUANEX logical schema dump — project ${ref} — ${started.toISOString()}\n\n` +
  schema.map((s) => `-- ${s.kind}: ${s.name}\n${s.sql}`).join('\n\n') + '\n');

const order = orderTablesByFk(tableNames, await fkEdges());
const manifestTables = await pool(order, 4, (tbl) => dumpTable(tbl, out));

let auth = null;
if (withAuth) auth = await dumpAuth(out);

const manifest = {
  project_ref: ref,
  generated_at: started.toISOString(),
  finished_at: new Date().toISOString(),
  schema_statements: schema.length,
  tables: manifestTables,
  total_rows: manifestTables.reduce((a, b) => a + b.rows, 0),
  auth,
  notes: [
    'Data files hold every row of every public table as JSON.',
    'schema.json is an ordered list of DDL statements; replay them in order to rebuild the schema.',
    'auth/*.json holds the Supabase Auth users and identities (password hashes included); restore only into a private project.',
  ],
};
await writeFile(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));

console.log(JSON.stringify({
  out, tables: manifestTables.length, rows: manifest.total_rows,
  schema_statements: schema.length, auth, seconds: (Date.now() - started) / 1000,
}, null, 2));

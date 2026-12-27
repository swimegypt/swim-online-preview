#!/usr/bin/env node
// AQUANEX — take or release the named lock that keeps two automated jobs off one
// database at the same time (0065_ops_lock.sql).
//
// Usage:
//   SUPABASE_ACCESS_TOKEN=... node scripts/db-lock.mjs acquire <project-ref> <name> <holder> [ttl-minutes]
//   SUPABASE_ACCESS_TOKEN=... node scripts/db-lock.mjs release <project-ref> <name> <holder>
//
// Exit codes: 0 held (or released), 1 busy — the caller must not write.

const API = 'https://api.supabase.com/v1';
const [mode, ref, name, holder, ttlArg] = process.argv.slice(2);
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ttl = Number(ttlArg || 45);

if (!token || !mode || !ref || !name || !holder) {
  console.error('usage: db-lock.mjs acquire|release <ref> <name> <holder> [ttl-minutes]');
  process.exit(2);
}

const q = (text) => text.replace(/'/g, "''");
const sql =
  mode === 'acquire'
    ? `select public.ops_lock_acquire('${q(name)}', '${q(holder)}', ${ttl}) as held;`
    : `select public.ops_lock_release('${q(name)}', '${q(holder)}') as released;`;

const res = await fetch(`${API}/projects/${ref}/database/query`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: sql }),
});
const text = await res.text();
if (!res.ok) {
  // The lock table arrives with 0065. Until it is applied on a project, say so
  // plainly instead of pretending the lock was taken.
  console.error(`lock ${mode} failed on ${ref}: ${text.slice(0, 300)}`);
  process.exit(1);
}

const row = JSON.parse(text)[0] || {};
const held = mode === 'acquire' ? row.held === true : true;
if (mode === 'acquire') {
  console.log(held ? `lock ${name} held by ${holder}` : `lock ${name} is busy — not starting`);
  process.exit(held ? 0 : 1);
}
console.log(`lock ${name} released (${row.released})`);

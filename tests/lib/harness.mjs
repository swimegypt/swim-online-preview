// AQUANEX test harness — talks to a scratch Supabase project only.
//
// Nothing here touches production. The project ref, the Management API token
// and the project's anon / service-role keys come from the environment, so the
// same tests run locally and in CI:
//
//   SUPABASE_ACCESS_TOKEN   personal access token (Management API)
//   SUPABASE_TEST_PROJECT_REF   the scratch project
//   SUPABASE_ANON_KEY       publishable key of that project
//   SUPABASE_SERVICE_ROLE_KEY   service key of that project (test fixtures only)

const API = 'https://api.supabase.com/v1';

export const ref = process.env.SUPABASE_TEST_PROJECT_REF;
export const mgmtToken = process.env.SUPABASE_ACCESS_TOKEN;
export const anonKey = process.env.SUPABASE_ANON_KEY;
export const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

export const baseUrl = ref ? `https://${ref}.supabase.co` : null;
export const configured = Boolean(ref && mgmtToken && anonKey && serviceKey);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function sql(query, attempt = 0) {
  const res = await fetch(`${API}/projects/${ref}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${mgmtToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (res.status === 429 || res.status >= 500) {
    if (attempt >= 6) throw new Error(`sql throttled: ${text.slice(0, 200)}`);
    await sleep(1200 * 2 ** attempt);
    return sql(query, attempt + 1);
  }
  if (!res.ok) throw new Error(`sql failed (${res.status}): ${text.slice(0, 400)}\n${query.slice(0, 200)}`);
  return text ? JSON.parse(text) : [];
}

export async function createUser(email, password, metadata) {
  const res = await fetch(`${baseUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true, ...(metadata ? { user_metadata: metadata } : {}) }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`createUser ${email}: ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
  return data.id;
}

export async function signIn(email, password) {
  const res = await fetch(`${baseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`signIn ${email}: ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
  return data.access_token;
}

// REST call as a given identity. `token` null means anonymous.
export async function rest(path, { token = null, method = 'GET', body, prefer } = {}) {
  const headers = { apikey: anonKey, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${baseUrl}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

export async function rpc(fn, args, token) {
  const res = await fetch(`${baseUrl}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args ?? {}),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

// Every table that carries an org_id is org-scoped by definition, and each one
// is a place a tenant could leak through. The list is read from the database so
// a table added tomorrow is covered by the isolation test without editing it.
export async function orgScopedTables() {
  const rows = await sql(`select table_name from information_schema.columns
    where table_schema = 'public' and column_name = 'org_id'
    group by 1 order by 1`);
  return rows.map((r) => r.table_name);
}

export const PASSWORD = 'Qa-Test-Pass-2026!';
export const stamp = Date.now().toString(36);

export async function cleanup(prefix) {
  // Deleting a test organisation runs into guards that exist for production
  // safety: the owner-permission protector, audit triggers that write
  // audit_events for a row being deleted, and FKs to auth.users. In a scratch
  // project the cleanup stands every user trigger down for its own
  // transaction, removes the orgs and their users, then puts them back.
  const toggle = (verb) => `do $$ declare r record; begin
    for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind = 'r' loop
      execute format('alter table public.%I ${verb} trigger user', r.relname);
    end loop; end $$;`;
  await sql(`${toggle('disable')}
    delete from public.store_sales where org_id in (select id from public.organizations where slug like '${prefix}%');
    delete from public.payment_refunds where org_id in (select id from public.organizations where slug like '${prefix}%');
    delete from public.payments where org_id in (select id from public.organizations where slug like '${prefix}%');
    delete from public.organizations where slug like '${prefix}%';
    delete from public.payments where recorded_by in (select id from auth.users where email like '${prefix}%');
    delete from auth.users where email like '${prefix}%';
    ${toggle('enable')}`);
}

// Writes made as the maintenance role have no JWT, so auth.uid() is null and
// the audit triggers would null out recorded_by. Setting the claim in the same
// statement gives the insert a real identity.
export async function asUser(userId, ...statements) {
  return sql(`select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);\n${statements.join('\n')}`);
}

export async function makeOrg({ slug, ownerId, name }) {
  const [org] = await sql(`insert into public.organizations (name, slug, created_by)
    values ('${name}', '${slug}', '${ownerId}') returning id`);
  await sql(`insert into public.org_members (org_id, user_id, role) values ('${org.id}', '${ownerId}', 'owner');`);
  await sql(`select public.seed_role_permissions('${org.id}');`);
  return org.id;
}

export async function addMember(orgId, userId, role) {
  const [row] = await sql(`insert into public.org_members (org_id, user_id, role)
    values ('${orgId}', '${userId}', '${role}') returning id`);
  return row.id;
}

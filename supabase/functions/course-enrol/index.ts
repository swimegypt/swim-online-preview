// POST /functions/v1/course-enrol
// Manual enrolment, owner only. This is the ONLY way a learner gets access to a
// paid level today: there is no checkout and the browser cannot enrol itself.
//
// Who may call it: a request carrying the service-role key in the Authorization
// header, i.e. the owner running it from the server side (curl, a script, or the
// Supabase dashboard). A user's JWT is rejected on purpose.
//
// Body: { email: string, course?: string, level?: number, note?: string, revoke?: boolean }
//
// Later, when Paymob exists: the webhook function verifies the HMAC signature of
// the callback, then calls enrolUser() below with the same arguments. Nothing in
// this file changes shape — only the caller does.

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

export async function enrolUser(
  admin: ReturnType<typeof createClient>,
  opts: { userId: string; course: string; level: number; note?: string; revoke?: boolean }
) {
  if (opts.revoke) {
    const { error } = await admin.from('enrollments')
      .update({ status: 'revoked', revoked_at: new Date().toISOString() })
      .eq('user_id', opts.userId).eq('course_id', opts.course).eq('level_no', opts.level);
    if (error) throw new Error(error.message);
    return { revoked: true };
  }
  const { data, error } = await admin.from('enrollments')
    .upsert({
      user_id: opts.userId, course_id: opts.course, level_no: opts.level,
      status: 'active', source: 'manual', note: opts.note ?? null, revoked_at: null
    }, { onConflict: 'user_id,course_id,level_no' })
    .select()
    .maybeSingle();
  if (error) throw new Error(error.message);
  return { enrollment: data };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  if (token !== serviceKey) return json({ error: 'owner only: this endpoint takes the service key, not a user token' }, 403);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }

  const admin0 = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);

  // Owner review of the requests learners send from the page.
  //   { action: 'list' }                     -> every pending request
  //   { action: 'approve' | 'reject', id }    -> decide one, same body as the
  //                                             coach path in the database
  const action = String(body.action || '').trim();
  if (action === 'list') {
    const { data, error } = await admin0
      .from('enrollments')
      .select('id, user_id, course_id, level_no, requested_at, status')
      .eq('status', 'pending')
      .order('requested_at', { ascending: true });
    if (error) return json({ error: error.message }, 500);
    const ids = [...new Set((data || []).map((r: any) => r.user_id))];
    const people = ids.length
      ? (await admin0.from('profiles').select('id, full_name, email').in('id', ids)).data || []
      : [];
    const byId = new Map(people.map((p: any) => [p.id, p]));
    return json({ ok: true, pending: (data || []).map((r: any) => ({ ...r, person: byId.get(r.user_id) || null })) });
  }
  if (action === 'approve' || action === 'reject') {
    const id = Number(body.id);
    if (!id) return json({ error: 'id is required' }, 400);
    const { data, error } = await admin0.rpc('decide_enrolment', {
      p_id: id, p_approve: action === 'approve', p_by: null
    });
    if (error) return json({ error: error.message }, 500);
    if (!data) return json({ error: 'that request is not pending any more' }, 409);
    return json({ ok: true, decided: action, enrollment: data });
  }

  const email = String(body.email || '').trim().toLowerCase();
  const course = String(body.course || 'beginner-swimming');
  const level = Number(body.level || 1);
  if (!email) return json({ error: 'email is required' }, 400);
  if (!(level >= 1 && level <= 3)) return json({ error: 'level must be 1..3' }, 400);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);

  // find the learner by email without listing every user
  const { data: profile, error: pErr } = await admin
    .from('profiles').select('id, email').ilike('email', email).maybeSingle();
  if (pErr) return json({ error: pErr.message }, 500);
  if (!profile) return json({ error: 'no account with that email' }, 404);

  try {
    const out = await enrolUser(admin, { userId: profile.id, course, level, note: body.note, revoke: !!body.revoke });
    return json({ ok: true, email, course, level, ...out });
  } catch (e) {
    return json({ error: String((e as Error).message) }, 500);
  }
});

// GET /functions/v1/course-video?lesson=<id>
// Returns a short-lived signed URL for a lesson video, and only when the caller
// is allowed to watch it: a free lesson, or an active enrolment for that level.
//
// The provider lives behind getSignedUrl() below. Today it is Supabase Storage
// (private bucket "course-videos"). Moving to Bunny Stream later means changing
// that one function and the VIDEO_PROVIDER secret — nothing else.
//
// Secrets (Supabase dashboard -> Edge Functions -> Secrets, never in code):
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY  (provided)
//   VIDEO_PROVIDER      = 'supabase' | 'bunny'   (default 'supabase')
//   BUNNY_LIBRARY_ID, BUNNY_API_KEY, BUNNY_TOKEN_KEY   (only when provider=bunny)
//   SIGNED_URL_SECONDS  = 600 (optional)

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const PROVIDER = Deno.env.get('VIDEO_PROVIDER') || 'supabase';
const TTL = Number(Deno.env.get('SIGNED_URL_SECONDS') || 600);

/** The single video interface. Swap the body, keep the signature. */
async function getSignedUrl(path: string): Promise<string> {
  if (PROVIDER === 'supabase') {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data, error } = await admin.storage.from('course-videos').createSignedUrl(path, TTL);
    if (error || !data) throw new Error('cannot sign: ' + (error?.message || 'unknown'));
    return data.signedUrl;
  }
  if (PROVIDER === 'bunny') {
    // Bunny Stream: token authentication, signed on the server.
    const lib = Deno.env.get('BUNNY_LIBRARY_ID')!;
    const key = Deno.env.get('BUNNY_TOKEN_KEY')!;
    const expires = Math.floor(Date.now() / 1000) + TTL;
    const raw = key + path + expires;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    const token = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
    return `https://iframe.mediadelivery.net/embed/${lib}/${path}?token=${token}&expires=${expires}`;
  }
  throw new Error('unknown provider ' + PROVIDER);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const url = new URL(req.url);
  const lessonId = url.searchParams.get('lesson');
  if (!lessonId) return json({ error: 'lesson is required' }, 400);

  const auth = req.headers.get('Authorization') || '';
  const anon = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } }
  });
  const { data: userData } = await anon.auth.getUser();
  const user = userData?.user;

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: lesson, error: lessonErr } = await admin
    .from('lessons')
    .select('id, course_id, level_no, free, published, video_path')
    .eq('id', lessonId)
    .maybeSingle();

  if (lessonErr) return json({ error: 'lookup failed' }, 500);
  if (!lesson || !lesson.published) return json({ error: 'not found' }, 404);
  if (!lesson.video_path) return json({ error: 'video not uploaded yet' }, 409);

  let allowed = lesson.free;
  if (!allowed) {
    if (!user) return json({ error: 'sign in to watch this lesson' }, 401);
    const { data: enr } = await admin
      .from('enrollments')
      .select('id')
      .eq('user_id', user.id)
      .eq('course_id', lesson.course_id)
      .eq('level_no', lesson.level_no)
      .eq('status', 'active')
      .maybeSingle();
    allowed = !!enr;
  }
  if (!allowed) return json({ error: 'this level needs an enrolment' }, 403);

  try {
    const signedUrl = await getSignedUrl(lesson.video_path);
    return json({ url: signedUrl, expires_in: TTL, provider: PROVIDER });
  } catch (e) {
    return json({ error: String(e?.message || e) }, 500);
  }
});

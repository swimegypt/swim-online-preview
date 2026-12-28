// AQUANEX — data layer. Every call goes to the database; the database is the
// authority on permissions, so a failure here is shown to the user, not hidden.

const API = (() => {
  const URL_BASE = 'https://sxznuhmkcndifpktwlho.supabase.co';
  const KEY = 'sb_publishable_uHLU-2QHm2AgPldu0IuhAw_2Mzls6vQ';
  // "remember me" off keeps the session in sessionStorage: it dies with the tab.
  const remember = () => localStorage.getItem('aquanex.remember') !== '0';
  const authStorage = {
    getItem: (k) => sessionStorage.getItem(k) ?? localStorage.getItem(k),
    setItem: (k, v) => {
      // write to exactly one store: a stale token in the other one would keep the
      // session alive after "remember me" was turned off
      if (remember()) { localStorage.setItem(k, v); sessionStorage.removeItem(k); }
      else { sessionStorage.setItem(k, v); localStorage.removeItem(k); }
    },
    removeItem: (k) => { sessionStorage.removeItem(k); localStorage.removeItem(k); },
  };
  const sb = window.supabase.createClient(URL_BASE, KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: authStorage },
  });

  const state = {
    session: null,
    memberships: [],
    org: null,
    role: null,
    memberId: null,
    locale: 'ar',
    theme: 'light',
  };

  async function resetPassword(email) {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.replace(/index\.html.*$/, 'index.html') });
    if (error) throw error;
  }

  async function signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  }

  async function signUp(email, password) {
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) throw error;
    return data;
  }

  async function signOut() {
    await sb.auth.signOut();
  }

  async function session() {
    const { data } = await sb.auth.getSession();
    state.session = data.session || null;
    return state.session;
  }

  async function claimInvitations() {
    const { data, error } = await sb.rpc('claim_invitations');
    if (error) return 0;
    return data || 0;
  }

  async function loadMemberships() {
    const uid = state.session?.user?.id;
    if (!uid) return [];
    const { data, error } = await sb.from('org_members')
      .select('id,org_id,role,full_name,is_active')
      .eq('user_id', uid).eq('is_active', true);
    if (error) throw error;
    state.memberships = data || [];
    return state.memberships;
  }

  function roles() {
    return state.memberships.filter((m) => m.org_id === state.org?.id).map((m) => m.role);
  }

  function isStaff() {
    return roles().some((r) => ['owner', 'manager', 'coach'].includes(r));
  }

  function canManage() {
    return roles().some((r) => ['owner', 'manager'].includes(r));
  }

  function isOwner() {
    return roles().includes('owner');
  }

  // one question, the same one the database asks: may this person do this here?
  // a missing map (older session, offline) falls back to the manage rule, which is
  // what the server did before the matrix existed.
  function can(capability) {
    const perms = state.perms || {};
    if (perms[capability] === undefined) return canManage();
    return perms[capability] === true;
  }

  async function selectOrg(orgId, fallbackName) {
    const { data, error } = await sb.from('organizations').select('*').eq('id', orgId).maybeSingle();
    if (error) throw error;
    // a swimmer is not an org member, so the row may be unreadable: keep a stub instead of failing
    state.org = data || { id: orgId, name: fallbackName || '', locale: 'ar' };
    const mine = state.memberships.filter((m) => m.org_id === orgId);
    state.role = mine[0]?.role || null;
    state.memberId = mine[0]?.id || null;
    // the capability map the server itself checks, so the screen asks the same question
    state.perms = {};
    try {
      const { data: perms } = await sb.rpc('my_permissions', { p_org: orgId });
      state.perms = perms || {};
    } catch (e) { state.perms = {}; }
    return state.org;
  }

  async function createOrganization(name, slug, locale) {
    const { data, error } = await sb.rpc('create_organization', {
      p_name: name, p_slug: slug, p_locale: locale || 'ar',
    });
    if (error) throw error;
    return data;
  }

  const orgId = () => state.org?.id;

  async function branches() {
    const { data, error } = await sb.from('branches').select('*').eq('org_id', orgId()).order('name');
    if (error) throw error;
    return data || [];
  }

  async function groups() {
    const { data, error } = await sb.from('groups').select(`
      id,name,level,capacity,branch_id,coach_member_id,is_active,
      branches(name),
      group_sessions(id,day_of_week,starts_at,ends_at),
      group_members(id,left_on)
    `).eq('org_id', orgId()).order('name');
    if (error) throw error;
    return (data || []).map((g) => ({
      ...g,
      enrolled: (g.group_members || []).filter((m) => !m.left_on).length,
      slots: (g.group_sessions || []).slice().sort((a, b) => a.day_of_week - b.day_of_week || a.starts_at.localeCompare(b.starts_at)),
    }));
  }

  async function swimmers() {
    const { data, error } = await sb.from('swimmers').select(`
      id,full_name,birth_date,gender,level,branch_id,is_active,medical_notes,medical_flag,created_at,
      group_members(id,left_on,groups(id,name,coach_member_id,group_sessions(day_of_week,starts_at,ends_at))),
      guardians(relation,is_primary,org_members(id,full_name,user_id,phone)),
      subscriptions(id,package_id,sessions_total,sessions_used,status,starts_on,packages(name))
    `).eq('org_id', orgId()).order('full_name');
    if (error) throw error;
    return (data || []).map((s) => ({
      ...s,
      groups: (s.group_members || []).filter((m) => !m.left_on).map((m) => m.groups).filter(Boolean),
      guardianList: (s.guardians || []).map((g) => g.org_members).filter(Boolean),
      // a frozen package is still the swimmer's current one: it keeps its card and can be resumed
      // the current package is the live one; if there is none, the most recent closed one still
      // holds the swimmer's numbers (a cancelled package keeps its sessions on the card)
      subscription: (s.subscriptions || [])
        .filter((x) => ['active', 'paused', 'cancelled', 'expired'].includes(x.status))
        .sort((a, b) => (a.status === 'paused') - (b.status === 'paused')
          || String(b.starts_on || '').localeCompare(String(a.starts_on || '')))[0] || null,
      subscriptions: s.subscriptions || [],
    }));
  }

  // the passport shows one swimmer: fetch that one, not the whole roster
  async function swimmerOne(id) {
    const { data, error } = await sb.from('swimmers').select(`
      id,full_name,birth_date,gender,level,branch_id,is_active,medical_notes,created_at,
      group_members(id,left_on,groups(id,name,group_sessions(day_of_week,starts_at,ends_at))),
      guardians(relation,is_primary,org_members(id,full_name,user_id)),
      subscriptions(id,package_id,sessions_total,sessions_used,status,starts_on,packages(name))
    `).eq('org_id', orgId()).eq('id', id).single();
    if (error) throw error;
    const s0 = data;
    return {
      ...s0,
      groups: (s0.group_members || []).filter((m) => !m.left_on).map((m) => m.groups).filter(Boolean),
      guardianList: (s0.guardians || []).map((g) => g.org_members).filter(Boolean),
      subscription: (s0.subscriptions || [])
        .filter((x) => ['active', 'paused', 'cancelled', 'expired'].includes(x.status))
        .sort((a, b) => (a.status === 'paused') - (b.status === 'paused')
          || String(b.starts_on || '').localeCompare(String(a.starts_on || '')))[0] || null,
      subscriptions: s0.subscriptions || [],
    };
  }

  // one round trip for the whole passport (see migration 0047)
  async function passportPayload(swimmerId) {
    const { data, error } = await sb.rpc('passport_payload', { p_swimmer: swimmerId });
    if (error) throw error;
    const d = data || {};
    const s0 = d.swimmer || {};
    const subs = s0.subscriptions || [];
    return {
      swimmer: {
        ...s0,
        guardianList: (s0.guardians || []).map((g) => ({ id: g.id, full_name: g.full_name, user_id: g.user_id })),
        subscription: subs
          .filter((x) => ['active', 'paused', 'cancelled', 'expired'].includes(x.status))
          .sort((a, b) => (a.status === 'paused') - (b.status === 'paused')
            || String(b.starts_on || '').localeCompare(String(a.starts_on || '')))[0] || null,
        subscriptions: subs,
      },
      attendance: d.attendance || [],
      marks: d.marks || [],
      skills: d.skills || [],
      coachName: d.coach || null,
    };
  }

  async function attendanceFor(swimmerId) {
    const { data, error } = await sb.from('attendance')
      .select('id,group_id,swimmer_id,session_date,status,note,recorded_by,recorded_at,updated_at,subscription_id,owed,makeup_for')
      .eq('org_id', orgId()).eq('swimmer_id', swimmerId)
      .order('session_date', { ascending: false }).limit(600);
    if (error) throw error;
    return data || [];
  }

  async function attendance({ groupId, from, to } = {}) {
    let q = sb.from('attendance')
      .select('id,group_id,swimmer_id,session_date,status,note,recorded_by,recorded_at,updated_at,subscription_id,owed,makeup_for')
      .eq('org_id', orgId()).order('session_date', { ascending: false }).limit(600);
    if (groupId) q = q.eq('group_id', groupId);
    if (from) q = q.gte('session_date', from);
    if (to) q = q.lte('session_date', to);
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  }

  // the sheet goes through the API layer now: one call, one key, and a key that
  // is derived from the marks themselves, so a retry of the same sheet is the
  // same request while a corrected sheet is a new one
  async function saveAttendance(rows) {
    const marks = rows.map((r) => `${r.swimmer_id}:${r.status}`).sort().join(',');
    let h = 2166136261;
    for (let i = 0; i < marks.length; i += 1) {
      h ^= marks.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const first = rows[0] || {};
    const key = `att-${first.group_id || 'g'}-${first.session_date || 'd'}-${(h >>> 0).toString(36)}`;
    const payload = rows.map((r) => ({
      group_id: r.group_id, swimmer_id: r.swimmer_id,
      session_date: r.session_date, status: r.status,
    }));
    const { data, error } = await sb.rpc('api_mark_attendance', {
      p_org: orgId(), p_rows: payload, p_key: key,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'save_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data;
  }

  // the day in one read: who came, who did not, who is running out, what came in.
  // the office reads this instead of adding up three screens by hand.
  async function dailyReport(date) {
    const { data, error } = await sb.rpc('api_daily_report', { p_org: orgId(), p_date: date || null });
    if (error) throw error;
    if (!data || data.ok !== true) throw new Error((data && data.error && data.error.code) || 'report_failed');
    return data.data;
  }

  // one group, one day: its seats and the swimmers already marked for it, so a freed
  // seat shows as free instead of the group reading full
  async function sessionRoster(groupId, date) {
    const { data, error } = await sb.rpc('api_session_roster', { p_org: orgId(), p_group: groupId, p_date: date || null });
    if (error) throw error;
    if (!data || data.ok !== true) throw new Error((data && data.error && data.error.code) || 'roster_failed');
    return data.data;
  }

  // a seat that frees up today can be taken today: the substitute pays from his own
  // subscription like any swimmer, and the row remembers the session it stands in for
  async function addSubstitute({ groupId, swimmerId, date, makeupFor }) {
    const key = `sub-${groupId}-${swimmerId}-${date}-${Date.now().toString(36)}`;
    const { data, error } = await sb.rpc('api_add_substitute', {
      p_org: orgId(), p_group: groupId, p_swimmer: swimmerId,
      p_date: date || null, p_makeup_for: makeupFor || null, p_key: key,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const refused = new Error((data && data.error && data.error.code) || 'substitute_failed');
      refused.code = refused.message;
      throw refused;
    }
    return data.data;
  }

  // owed sessions close only when the office confirms them, and only as far as there is balance
  async function settleOwed(swimmerId) {
    const key = `owed-${swimmerId}-${Date.now().toString(36)}`;
    const { data, error } = await sb.rpc('api_settle_owed', { p_org: orgId(), p_swimmer: swimmerId, p_key: key });
    if (error) throw error;
    if (!data || data.ok !== true) throw new Error((data && data.error && data.error.code) || 'settle_failed');
    return data.data;
  }

  // one group, one day: the correction path a wrong sheet needs (migration 0048).
  // the function checks owner/manager itself and returns how many rows went
  async function clearAttendanceDay(groupId, date) {
    const { data, error } = await sb.rpc('attendance_clear_day', { p_group_id: groupId, p_date: date });
    if (error) throw error;
    return Number(data) || 0;
  }

  async function packages() {
    const { data, error } = await sb.from('packages').select('*').eq('org_id', orgId()).order('sessions_count');
    if (error) throw error;
    return data || [];
  }

  async function payments(limit = 200) {
    const { data, error } = await sb.from('payments')
      .select('id,swimmer_id,subscription_id,amount,method,paid_on,reference,note,invoice_no,recorded_by,created_at,swimmers(full_name),subscriptions(package_id,sessions_total,starts_on,discount_amount,discount_reason,packages(name,price))')
      .eq('org_id', orgId()).order('paid_on', { ascending: false }).limit(limit);
    if (error) throw error;
    return data || [];
  }

  async function paymentsInRange(from, to) {
    const { data, error } = await sb.from('payments')
      .select('id,swimmer_id,amount,method,paid_on,swimmers(full_name)')
      .eq('org_id', orgId()).gte('paid_on', from).lte('paid_on', to)
      .order('paid_on', { ascending: false });
    if (error) throw error;
    return data || [];
  }


  // the subscription's life as the office sees it: freeze, resume, extend, exhaustion, expiry
  async function subscriptionEvents(limit = 60) {
    const { data, error } = await sb.from('subscription_events')
      .select('id,subscription_id,swimmer_id,kind,text,at,swimmer_name,ref_date,swimmers(full_name)')
      .eq('org_id', orgId()).order('at', { ascending: false }).limit(limit);
    if (error) throw error;
    return data || [];
  }

  // expiry is a date passing, so it is caught up once per load; the function is idempotent
  async function catchUpNotices() {
    const { error } = await sb.rpc('catch_up_subscription_notices', { p_org: orgId() });
    return error ? 0 : 1;
  }

  // the signed-in person's own swimmer card (security-definer function: works without org membership)
  async function mySwimmer() {
    const { data, error } = await sb.rpc('my_swimmer_card');
    if (error) return null;
    if (!data || !data.swimmer) return null;
    const card = data;
    const subs = (card.subscriptions || []).slice();
    let sub = card.subscription || null;
    if (!sub && !subs.length) {
      // the card function only lists an active package, but a frozen one is still the swimmer's
      // own: read it directly so the screen keeps the remaining sessions instead of "no package"
      const { data: own } = await sb.from('subscriptions')
        .select('id,sessions_total,sessions_used,status,starts_on,ends_on')
        .eq('swimmer_id', card.swimmer.id).eq('status', 'paused')
        .order('starts_on', { ascending: false }).limit(1);
      if (own && own.length) { sub = own[0]; subs.push(own[0]); }
    }
    return {
      ...card.swimmer,
      org_id: card.swimmer.org_id,
      org_name: card.org_name || '',
      groups: (card.groups || []).map((g) => ({ ...g, group_sessions: g.slots || [] })),
      subscription: sub,
      subscriptions: subs,
      attendance: card.attendance || [],
      payments: card.payments || [],
    };
  }

  // one door for settings: the server keeps the whitelist of fields a club may
  // change, and the key comes from the values so a double tap applies once
  async function updateSettings(patch) {
    const seed = JSON.stringify(patch);
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await sb.rpc('api_update_settings', {
      p_org: orgId(), p_patch: patch, p_key: `set-${(h >>> 0).toString(36)}`,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'settings_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data;
  }

  async function saveOrgSettings(patch) {
    const clean = {};
    for (const k of ['name', 'locale', 'timezone', 'session_minutes', 'logo_url',
      'invoice_note', 'invoice_note_en', 'invoice_show_logo']) {
      if (patch[k] !== undefined) clean[k] = patch[k];
    }
    await updateSettings(clean);
  }

  async function saveInvoiceFields(fields) {
    await updateSettings({ invoice_fields: fields });
  }

  async function saveInvoiceNumbering(prefix, next) {
    await updateSettings({ invoice_prefix: prefix, invoice_next_no: Number(next) || 1 });
  }

  async function saveTax(rate, label) {
    await updateSettings({ tax_rate: Number(rate) || 0, tax_label: label || null });
  }

  async function exportOrganization() {
    const { data, error } = await sb.rpc('export_organization', { p_org: orgId() });
    if (error) throw error;
    return data || {};
  }

  async function deleteOrganization(name) {
    const { error } = await sb.rpc('delete_organization', { p_org: orgId(), p_confirm: String(name || '') });
    if (error) throw error;
  }

  async function changePassword(next) {
    const { error } = await sb.auth.updateUser({ password: next });
    if (error) throw error;
  }

  async function deleteBranch(id) {
    const { error } = await sb.rpc('delete_branch', { p_id: id });
    if (error) throw error;
  }

  // ---- expenses: what went out, so a month can show a net figure ----
  async function expenses() {
    const { data, error } = await sb.from('expenses').select('*').eq('org_id', orgId())
      .order('spent_on', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async function addExpense(payload) {
    const { data, error } = await sb.rpc('api_record_expense', {
      p_org: orgId(), p_amount: Number(payload.amount || 0),
      p_category: String(payload.category || '').trim(),
      p_spent_on: payload.spent_on || null, p_note: payload.note || null,
      p_key: keyFrom('ex', [payload.amount, payload.category, payload.spent_on || '', payload.note || '']),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return { ...(data.data || {}), id: data.data && data.data.expense_id };
  }

  async function deleteExpense(id) {
    const { data, error } = await sb.rpc('api_delete_expense', {
      p_org: orgId(), p_expense: id, p_key: keyFrom('xd', [id]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  // ---- refunds: money going back, kept as its own row so the payment itself never changes ----
  async function refunds() {
    const { data, error } = await sb.from('payment_refunds').select('*').eq('org_id', orgId())
      .order('refunded_on', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async function addRefund({ paymentId, amount, reason, refundedOn }) {
    // the refund goes through the API layer too: same envelope, same key rule
    const seed = [paymentId, amount, reason || '', refundedOn || ''].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data: res, error: resErr } = await sb.rpc('api_refund_payment', {
      p_org: orgId(), p_payment: paymentId, p_amount: amount,
      p_reason: reason, p_key: `ref-${paymentId}-${(h >>> 0).toString(36)}`,
      p_refunded_on: refundedOn || null,
    });
    if (resErr) throw resErr;
    if (!res || res.ok !== true) {
      const code = (res && res.error && res.error.code) || 'refund_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return res.data;
  }

  async function deleteRefund(id) {
    const { data, error } = await sb.rpc('api_delete_refund', {
      p_org: orgId(), p_refund: id, p_key: keyFrom('rd', [id]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function orgInvoiceSettings() {
    const { data, error } = await sb.rpc('org_invoice_settings');
    if (error) return null;
    return data || null;
  }

  async function currentOrg() {
    const { data, error } = await sb.from('organizations')
      .select('id,name,slug,locale,timezone,logo_url,session_minutes,invoice_note,invoice_note_en,invoice_show_logo,invoice_fields,invoice_prefix,invoice_next_no,tax_rate,tax_label').eq('id', orgId()).single();
    if (error) throw error;
    return data;
  }

  async function slugAvailable(slug) {
    const { data, error } = await sb.rpc('slug_available', { p_slug: String(slug || '').toLowerCase() });
    if (error) throw error;
    return !!data;
  }

  async function updateOrg(patch) {
    const { data, error } = await sb.from('organizations').update(patch).eq('id', orgId()).select();
    if (error) throw error;
    // a row the server refused to touch comes back as an empty list, not as an error:
    // saying nothing here is how a manager saw a silent 204 and «مفيش بيانات كفاية للعرض»
    if (!Array.isArray(data) || !data.length) {
      const refused = new Error('not_allowed_settings');
      refused.code = 'not_allowed_settings';
      throw refused;
    }
    return data[0];
  }

  async function uploadLogo(file) {
    const ext = (file.name.split('.').pop() || 'png').toLowerCase();
    const path = `${orgId()}/logo-${Date.now()}.${ext}`;
    const { error } = await sb.storage.from('org-logos').upload(path, file, { upsert: true, contentType: file.type });
    if (error) throw error;
    const { data } = sb.storage.from('org-logos').getPublicUrl(path);
    return data.publicUrl;
  }

  async function members() {
    const { data, error } = await sb.from('org_members')
      .select('id,user_id,role,full_name,is_active,created_at')
      .eq('org_id', orgId()).order('created_at');
    if (error) throw error;
    return data || [];
  }

  function keyFrom(prefix, parts) {
    const seed = parts.map((x) => (x === null || x === undefined ? '' : String(x))).join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    return `${prefix}-${(h >>> 0).toString(36)}`;
  }

  function refused(data, fallback) {
    const code = (data && data.error && data.error.code) || fallback;
    const err = new Error(code);
    err.code = code;
    return err;
  }

  async function addSwimmer(payload) {
    const name = String(payload.full_name || payload.name || '').trim();
    const { data, error } = await sb.rpc('api_add_swimmer', {
      p_org: orgId(), p_name: name,
      p_birth: payload.birth_date || null, p_gender: payload.gender || null,
      p_level: payload.level || null, p_branch: payload.branch_id || null,
      p_group: payload.group_id || null,
      p_key: keyFrom('sw', [name.toLowerCase(), payload.birth_date || '', payload.group_id || '']),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    // the screen still reads the new swimmer as a row, so keep `id` on it
    return { ...(data.data || {}), id: data.data && data.data.swimmer_id };
  }

  async function addGroup(payload) {
    const name = String(payload.name || '').trim();
    const seed = [name.toLowerCase(), payload.branch_id, payload.capacity, payload.level || '',
      payload.coach_member_id || '', payload.day ?? '', payload.start || '', payload.end || ''].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await sb.rpc('api_add_group_full', {
      p_org: orgId(), p_name: name, p_branch: payload.branch_id,
      p_capacity: payload.capacity ? Number(payload.capacity) : null,
      p_level: payload.level || null, p_coach: payload.coach_member_id || null,
      p_day: payload.day === undefined || payload.day === null || payload.day === '' ? null : Number(payload.day),
      p_start: payload.start || null, p_end: payload.end || null,
      p_key: `gf-${(h >>> 0).toString(36)}`,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'save_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data || {};
  }

  // the wizard's step 3: the group and its first weekly time in one call, so a
  // failure between them cannot leave a group with no time
  async function addGroupWithSlot({ name, branch_id, capacity, day, start, end }) {
    const clean = String(name || '').trim();
    const seed = [clean.toLowerCase(), branch_id, capacity || '', day, start, end].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await sb.rpc('api_add_group', {
      p_org: orgId(), p_name: clean, p_branch: branch_id,
      p_capacity: capacity ? Number(capacity) : null,
      p_day: Number(day), p_start: start, p_end: end,
      p_key: `gr-${(h >>> 0).toString(36)}`,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'save_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data || {};
  }

  // a whole week of times in one call: the rows land together or not at all
  async function addSlots(groupId, slots) {
    if (!slots.length) return [];
    const clean = slots.map((s) => ({
      day_of_week: Number(s.day_of_week), starts_at: s.starts_at, ends_at: s.ends_at,
    }));
    const { data, error } = await sb.rpc('api_add_slots', {
      p_org: orgId(), p_group: groupId, p_slots: clean,
      p_key: keyFrom('as', [groupId, JSON.stringify(clean)]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return (data.data && data.data.slot_ids) || [];
  }

  // one slot at a time: an edit or a delete must never rewrite the whole group's week
  async function updateSlot(id, patch) {
    const seed = [id, patch.day_of_week, patch.starts_at, patch.ends_at].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await sb.rpc('api_edit_slot', {
      p_org: orgId(), p_slot: id, p_day: Number(patch.day_of_week),
      p_start: patch.starts_at, p_end: patch.ends_at,
      p_key: `es-${(h >>> 0).toString(36)}`,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'save_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data || {};
  }

  async function deleteSlot(id) {
    const { data, error } = await sb.rpc('api_delete_slot', {
      p_org: orgId(), p_slot: id, p_key: `ds-${String(id).replace(/-/g, '').slice(0, 16)}`,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'save_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data || {};
  }

  async function memberContacts() {
    const { data, error } = await sb.from('member_contacts').select('member_id,email').eq('org_id', orgId());
    if (error) return {};                       // a coach or a parent simply has no access
    return Object.fromEntries((data || []).map((r) => [r.member_id, r.email]));
  }

  async function resetMemberPassword(email) {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.replace(/app\.html.*$/, 'index.html') });
    if (error) throw error;
  }

  async function replaceSlots(groupId, slots) {
    const { error: delErr } = await sb.from('group_sessions').delete().eq('group_id', groupId).eq('org_id', orgId());
    if (delErr) throw delErr;
    return addSlots(groupId, slots);
  }

  // reconcile a group's week: keep what stayed (same row, same id), add what is new,
  // remove only what the user actually removed
  async function syncSlots(groupId, current, next) {
    const key = (x) => `${Number(x.day_of_week)}|${String(x.starts_at).slice(0, 5)}|${String(x.ends_at || '').slice(0, 5)}`;
    const before = current || [];
    const after = next || [];
    const beforeKeys = new Set(before.map(key));
    const afterKeys = new Set(after.map(key));
    const keep = before.filter((x) => afterKeys.has(key(x)));
    const drop = before.filter((x) => !afterKeys.has(key(x)));
    const add = after.filter((x) => !beforeKeys.has(key(x)));
    for (const row of drop) await deleteSlot(row.id);
    for (const row of add) await addSlots(groupId, [{ day_of_week: Number(row.day_of_week), starts_at: row.starts_at, ends_at: row.ends_at }]);
    return { kept: keep.length, added: add.length, removed: drop.length };
  }

  async function marks(swimmerId) {
    const { data, error } = await sb.from('swim_marks')
      // recorded_by travels with the row: it is how the screen tells a time a
      // person entered from one a watch dropped in
      .select('id,stroke,distance_m,seconds,recorded_on,kind,meet_name,note,recorded_by,pool_length')
      .eq('org_id', orgId()).eq('swimmer_id', swimmerId)
      .order('recorded_on', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async function addMark(payload) {
    const p = payload || {};
    const { data, error } = await sb.rpc('api_add_mark', {
      p_org: orgId(), p_swimmer: p.swimmer_id, p_stroke: p.stroke,
      p_distance_m: Number(p.distance_m), p_seconds: Number(p.seconds),
      p_recorded_on: p.recorded_on, p_kind: p.kind || 'trial',
      p_meet_name: p.meet_name || null, p_note: p.note || null,
      // 25 or 50, or null when the person recording does not say
      p_pool_length: p.pool_length ? Number(p.pool_length) : null,
      p_key: keyFrom('mk', [p.swimmer_id, p.stroke, p.distance_m, p.seconds, p.recorded_on]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function skills(swimmerId) {
    const { data, error } = await sb.from('skill_ratings')
      .select('id,skill,stars,assessed_on,note')
      .eq('org_id', orgId()).eq('swimmer_id', swimmerId)
      .order('assessed_on', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async function addSkillRating(payload) {
    const p = payload || {};
    const { data, error } = await sb.rpc('api_add_skill_rating', {
      p_org: orgId(), p_swimmer: p.swimmer_id, p_skill: p.skill, p_stars: Number(p.stars),
      p_assessed_on: p.assessed_on, p_note: p.note || null,
      p_key: keyFrom('sk', [p.swimmer_id, p.skill, p.stars, p.assessed_on]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  // ---- levels and assessment: a ladder, not a word in a text box ----
  async function assessmentPayload(swimmerId) {
    const { data, error } = await sb.rpc('assessment_payload', { p_swimmer: swimmerId });
    if (error) throw error;
    return data || { current: null, levels: [], history: [] };
  }

  async function saveAssessment({ swimmerId, scores, decision, note }) {
    const { data, error } = await sb.rpc('save_assessment', {
      p_swimmer: swimmerId, p_scores: scores || [], p_decision: decision, p_note: note || null,
    });
    if (error) throw error;
    return data;
  }

  // the certificate is issued by the database: no promotion, no certificate
  async function questCertificate(swimmerId, assessmentId) {
    const { data, error } = await sb.rpc('api_quest_certificate', { p_swimmer: swimmerId, p_assessment: assessmentId || null });
    if (error) throw error;
    if (!data || data.ok !== true) return null;
    return data.data || null;
  }

  // a certificate number anyone can check, signed in or not
  async function verifyCertificate(no) {
    const { data, error } = await sb.rpc('api_verify_certificate', { p_no: no });
    if (error) throw error;
    return (data && data.ok === true) ? data.data : null;
  }

  async function coachName(swimmerId) {
    const { data, error } = await sb.rpc('coach_name_of_swimmer', { p_swimmer: swimmerId });
    if (error) return null;
    return data || null;
  }

  async function myPassport() {
    const { data, error } = await sb.rpc('my_passport');
    if (error) throw error;
    return data;
  }

  async function addPackage(payload) {
    const name = String(payload.name || '').trim();
    const sessions = Number(payload.sessions_count || 0);
    const price = Number(payload.price || 0);
    const validity = payload.validity_days ? Number(payload.validity_days) : null;
    const seed = [name.toLowerCase(), sessions, price, validity || ''].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await sb.rpc('api_add_package', {
      p_org: orgId(), p_name: name, p_sessions: sessions, p_price: price,
      p_validity_days: validity, p_key: `pk-${(h >>> 0).toString(36)}`,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'save_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data || {};
  }

  // one call carries the edit and the featured flag: two featured packages can
  // no longer happen because the old one is cleared in the same transaction
  async function updatePackage(id, payload) {
    const { data, error } = await sb.rpc('api_update_package', {
      p_org: orgId(), p_package: id, p_patch: payload || {},
      p_key: keyFrom('pu', [id, JSON.stringify(payload || {})]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function addBranch(payload) {
    const name = String(payload.name || '').trim();
    const phone = payload.phone ? String(payload.phone).trim() : null;
    const seed = [name.toLowerCase(), phone || ''].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await sb.rpc('api_add_branch', {
      p_org: orgId(), p_name: name, p_phone: phone, p_key: `br-${(h >>> 0).toString(36)}`,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'save_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data || {};
  }

  async function updateBranch(id, patch) {
    const { data, error } = await sb.rpc('api_update_branch', {
      p_org: orgId(), p_branch: id, p_patch: patch || {},
      p_key: keyFrom('bu', [id, JSON.stringify(patch || {})]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  // the subscription goes through the API layer: one call, one key derived from
  // what is being started, and the club's own swimmer and package checked on the server
  async function startSubscription({ swimmerId, packageId, sessionsTotal, discountAmount = 0, discountReason = null }) {
    const seed = [swimmerId, packageId, sessionsTotal, Number(discountAmount) || 0, discountReason || ''].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await sb.rpc('api_create_subscription', {
      p_org: orgId(), p_swimmer: swimmerId, p_package: packageId,
      p_sessions: sessionsTotal, p_key: `sub-${(h >>> 0).toString(36)}`,
      p_discount: Number(discountAmount) || 0,
      p_discount_reason: (Number(discountAmount) || 0) > 0 ? (discountReason || null) : null,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'subscription_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data;
  }

  async function updateSubscription(id, patch) {
    const { data, error } = await sb.from('subscriptions').update(patch).eq('id', id).eq('org_id', orgId()).select().single();
    if (error) throw error;
    return data;
  }

  // the payment goes through the API layer: one call, one key, and the key is
  // derived from what is being recorded, so a double tap is the same request
  async function recordPayment({ swimmerId, subscriptionId, amount, method, paidOn, reference, note }) {
    const when = paidOn || UI.localISO();
    const seed = [swimmerId || '', subscriptionId || '', amount, method, when, reference || '', note || ''].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const key = `pay-${when}-${(h >>> 0).toString(36)}`;
    const { data, error } = await sb.rpc('api_record_payment', {
      p_org: orgId(), p_amount: amount, p_method: method, p_key: key,
      p_paid_on: when, p_subscription: subscriptionId || null,
      p_swimmer: swimmerId || null, p_reference: reference || null, p_note: note || null,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'payment_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data;
  }

  async function updateSwimmer(id, patch) {
    const { data, error } = await sb.rpc('api_update_swimmer', {
      p_org: orgId(), p_swimmer: id, p_patch: patch || {},
      p_key: keyFrom('su', [id, JSON.stringify(patch || {})]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function deleteSwimmer(id) {
    const { data, error } = await sb.rpc('api_delete_swimmer', {
      p_org: orgId(), p_swimmer: id, p_key: keyFrom('sd', [id]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function updateGroup(id, patch) {
    const { data, error } = await sb.rpc('api_update_group', {
      p_org: orgId(), p_group: id, p_patch: patch || {},
      p_key: keyFrom('gu', [id, JSON.stringify(patch || {})]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function setActive(kind, id, active) {
    if (!{ group: 1, branch: 1, package: 1 }[kind]) throw new Error('unknown_kind');
    const { data, error } = await sb.rpc('api_set_active', {
      p_org: orgId(), p_kind: kind, p_entity: id, p_active: !!active,
      p_key: keyFrom('sa', [kind, id, !!active]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  // the lifecycle: one reading of a subscription, and the three moves that change it
  // settings the academy runs on: opening hours, capacity, and what each role may do
  async function branchHours() {
    const { data, error } = await sb.from('branch_hours')
      .select('id,branch_id,weekday,opens_at,closes_at').eq('org_id', orgId());
    if (error) throw error;
    return data || [];
  }

  async function saveBranchHours(branchId, rows) {
    const { data, error } = await sb.rpc('api_set_branch_hours', {
      p_org: orgId(), p_branch: branchId, p_rows: rows || [],
      p_key: keyFrom('bh', [branchId, JSON.stringify(rows || [])]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function rolePermissions() {
    const { data, error } = await sb.from('role_permissions')
      .select('role,capability,allowed').eq('org_id', orgId());
    if (error) throw error;
    return data || [];
  }

  // capabilities go through the API layer: owner-only on the server, and the
  // key is the change itself so a double tap sets the same thing twice
  async function setRolePermission(role, capability, allowed) {
    const seed = [role, capability, String(allowed)].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await sb.rpc('api_set_capability', {
      p_org: orgId(), p_role: role, p_capability: capability, p_allowed: allowed,
      p_key: `cap-${(h >>> 0).toString(36)}`,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'capability_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data;
  }

  async function myPermissions() {
    const { data, error } = await sb.rpc('my_permissions', { p_org: orgId() });
    if (error) return {};
    return data || {};
  }


  // every package with its life state, so the report can show frozen and expired rows too

  // the reports screen reads through one gated function: same rows, one permission check
  async function reportPayload(from, to) {
    const { data, error } = await sb.rpc('report_payload', { p_from: from, p_to: to });
    if (error) throw error;
    return data || { attendance: [], payments: [], balance: [], states: [] };
  }

  // the swimmer's own package state, including why it is frozen and until when
  async function mySubscriptionStates() {
    const { data, error } = await sb.rpc('my_subscription_states');
    if (error) return [];
    return data || [];
  }

  async function balanceReport() {
    const { data, error } = await sb.rpc('subscription_balance_report');
    if (error) throw error;
    return data || [];
  }

  async function subscriptionStates() {
    const { data, error } = await sb.rpc('subscription_states');
    if (error) throw error;
    return data || [];
  }

  async function subscriptionAction(id, action, { days = null, endsOn = null, reason } = {}) {
    const seed = [id, action, days || '', endsOn || '', reason || ''].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await sb.rpc('api_subscription_action', {
      p_org: orgId(), p_subscription: id, p_action: action, p_reason: reason,
      p_key: `act-${(h >>> 0).toString(36)}`, p_days: days, p_ends_on: endsOn,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'action_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data;
  }

  async function sweepSubscriptions() {
    const { error } = await sb.rpc('sweep_subscriptions');
    if (error) throw error;
  }

  async function audit(opts = {}) {
    const { entity, action, from, to, q, actor, actorIds, page = 0, size = 25 } = opts;
    let query = sb.from('audit_events')
      .select('id,actor,action,entity,entity_id,detail,at', { count: 'exact' })
      .eq('org_id', orgId());
    if (entity) query = query.eq('entity', entity);
    if (action) query = query.eq('action', action);
    if (from) query = query.gte('at', `${from}T00:00:00`);
    if (to) query = query.lte('at', `${to}T23:59:59`);
    if (actor) query = query.eq('actor', actor);
    if (actorIds && actorIds.length) query = query.in('actor', actorIds);
    if (q) query = query.or(`entity.ilike.%${q}%,action.ilike.%${q}%`);
    const { data, error, count } = await query
      .order('at', { ascending: false })
      .range(page * size, page * size + size - 1);
    if (error) throw error;
    return { rows: data || [], total: count || 0, page, size };
  }

  async function auditFacets() {
    const { data, error } = await sb.from('audit_events')
      .select('entity,action').eq('org_id', orgId()).limit(2000);
    if (error) throw error;
    const entities = [...new Set((data || []).map((r) => r.entity))].sort();
    const actions = [...new Set((data || []).map((r) => r.action))].sort();
    return { entities, actions };
  }

  async function setMemberRole(id, role) {
    const { error } = await sb.rpc('set_member_role', { p_member: id, p_role: role });
    if (error) throw error;
  }

  // switching a member off goes through the API layer: the server refuses
  // switching yourself off and refuses leaving the club without an owner
  async function setMemberActive(id, active) {
    const { data, error } = await sb.rpc('api_set_member_active', {
      p_org: orgId(), p_member: id, p_active: active,
      p_key: `mem-${id}-${active ? 'on' : 'off'}`,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'member_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data;
  }

  // the office keeps the guardian's number on the member row; WhatsApp reads it from there
  async function updateMemberPhone(memberId, phone) {
    const { data, error } = await sb.rpc('api_update_member_phone', {
      p_org: orgId(), p_member: memberId, p_phone: phone || null,
      p_key: keyFrom('mp', [memberId, phone || '']),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function invites() {
    const { data, error } = await sb.from('member_invites')
      .select('id,email,role,created_at').eq('org_id', orgId()).order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async function cancelInvite(id) {
    const { data, error } = await sb.rpc('api_delete_invite', {
      p_org: orgId(), p_invite: id, p_key: keyFrom('iv', [id]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function deletePayment(id) {
    const { data, error } = await sb.rpc('api_delete_payment', {
      p_org: orgId(), p_payment: id, p_key: keyFrom('pd', [id]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function inviteMember(email, role) {
    const seed = [String(email).toLowerCase().trim(), role].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data: res, error } = await sb.rpc('api_invite_member', {
      p_org: orgId(), p_email: email, p_role: role, p_key: `inv-${(h >>> 0).toString(36)}`,
    });
    if (error) throw error;
    if (!res || res.ok !== true) {
      const code = (res && res.error && res.error.code) || 'invite_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    const data = res.data.result;
    if (data === 'added') {
      // the person is on the team now: keep their address beside the member, not on the roster
      const { data: m } = await sb.from('org_members').select('id').eq('org_id', orgId()).eq('role', role).order('created_at', { ascending: false }).limit(1);
      const memberId = (m && m[0] && m[0].id) || null;
      if (memberId) await saveContact(memberId, email).catch(() => {});
    }
    return data;
  }

  async function saveContact(memberId, email) {
    const { data, error } = await sb.rpc('api_save_contact', {
      p_org: orgId(), p_member: memberId, p_email: email,
      p_key: keyFrom('mc', [memberId, String(email || '').toLowerCase()]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function linkGuardian({ swimmerId, memberId, relation }) {
    const { data, error } = await sb.rpc('api_add_guardian', {
      p_org: orgId(), p_swimmer: swimmerId, p_member: memberId, p_relation: relation || null,
      p_key: keyFrom('gd', [swimmerId, memberId]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  // a swimmer can move between groups: leaving closes the old membership, joining re-opens it
  async function addToGroup({ groupId, swimmerId }) {
    const { data, error } = await sb.rpc('api_set_swimmer_group', {
      p_org: orgId(), p_swimmer: swimmerId, p_group: groupId, p_join: true,
      p_key: keyFrom('sg', [swimmerId, groupId, 'join']),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function groupAttendanceCount({ groupId, swimmerId }) {
    const { count, error } = await sb.from('attendance')
      .select('id', { count: 'exact', head: true })
      .eq('group_id', groupId).eq('swimmer_id', swimmerId);
    if (error) throw error;
    return count || 0;
  }

  async function removeFromGroup({ groupId, swimmerId }) {
    const { data, error } = await sb.rpc('api_set_swimmer_group', {
      p_org: orgId(), p_swimmer: swimmerId, p_group: groupId, p_join: false,
      p_key: keyFrom('sg', [swimmerId, groupId, 'leave']),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw refused(data, 'save_failed');
    return data.data || {};
  }

  async function joinGroup({ groupId, swimmerId }) {
    return addToGroup({ groupId, swimmerId });
  }


  // ---- parent portal: the family's own receipts, messages ----
  async function adjustSubscription(payload) {
    const seed = [payload.id, payload.sessions_total, payload.sessions_used, payload.status, payload.ends_on || '', payload.reason || ''].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await sb.rpc('api_adjust_subscription', {
      p_org: orgId(), p_subscription: payload.id, p_total: payload.sessions_total,
      p_used: payload.sessions_used, p_status: payload.status, p_reason: payload.reason || '',
      p_key: `adj-${(h >>> 0).toString(36)}`, p_ends_on: payload.ends_on || null,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'adjust_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data;
  }

  async function balanceDiff() {
    const { data, error } = await sb.rpc('subscription_balance_diff');
    if (error) throw error;
    return data || [];
  }

  async function myPayments() {
    const { data, error } = await sb.from('payments')
      .select('id,swimmer_id,amount,method,paid_on,reference,note,invoice_no,swimmers(full_name),subscriptions(package_id,sessions_total,starts_on,packages(name))')
      .order('paid_on', { ascending: false }).limit(100);
    if (error) throw error;
    return data || [];
  }

  // ---- notifications: the parent's own list, their switches, and their devices ----
  async function myNotifications(unreadOnly = false) {
    const { data, error } = await sb.rpc('my_notifications', { p_unread_only: !!unreadOnly });
    if (error) throw error;
    return data || [];
  }

  async function markNotificationsRead(ids) {
    const { data, error } = await sb.rpc('mark_notifications_read', { p_ids: ids && ids.length ? ids : null });
    if (error) throw error;
    return data || 0;
  }

  async function notificationPrefs() {
    const { data, error } = await sb.rpc('my_notification_prefs');
    if (error) throw error;
    return data || { push_enabled: true, kinds: {} };
  }

  async function saveNotificationPrefs(patch) {
    const { data, error } = await sb.rpc('save_notification_prefs', {
      p_push: patch && typeof patch.push_enabled === 'boolean' ? patch.push_enabled : null,
      p_kinds: (patch && patch.kinds) || null,
    });
    if (error) throw error;
    return data;
  }

  async function registerPushSubscription(sub) {
    const json = typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
    const { data, error } = await sb.rpc('register_push_subscription', {
      p_endpoint: json.endpoint,
      p_p256dh: (json.keys && json.keys.p256dh) || '',
      p_auth: (json.keys && json.keys.auth) || '',
      p_user_agent: navigator.userAgent.slice(0, 200),
      // the language the phone reads: the push itself is written in it
      p_locale: document.documentElement.lang === 'en' ? 'en' : 'ar',
    });
    if (error) throw error;
    return data;
  }

  async function removePushSubscription(endpoint) {
    const { data, error } = await sb.rpc('remove_push_subscription', { p_endpoint: endpoint });
    if (error) throw error;
    return data;
  }

  async function myMessages() {
    const { data, error } = await sb.from('parent_messages')
      .select('id,subject,body,status,reply_body,replied_at,created_at,swimmer_id')
      .order('created_at', { ascending: false }).limit(50);
    if (error) throw error;
    return data || [];
  }

  // the message goes through the API layer: the sender is the caller's own
  // membership, decided on the server, and the key comes from the message itself
  async function sendMessage(payload) {
    const seed = [payload.subject, payload.body, payload.kind || 'question', payload.swimmer_id || ''].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await sb.rpc('api_send_message', {
      p_org: orgId(), p_subject: payload.subject, p_body: payload.body,
      p_kind: payload.kind || 'question', p_swimmer: payload.swimmer_id || null,
      p_key: `msg-${(h >>> 0).toString(36)}`,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'message_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data;
  }

  async function inbox() {
    const { data, error } = await sb.from('parent_messages')
      .select('id,subject,body,kind,status,reply_body,replied_at,created_at,swimmer_id,org_members(full_name),swimmers(full_name)')
      .eq('org_id', orgId()).order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return data || [];
  }

  async function replyMessage(id, replyBody) {
    const seed = [id, replyBody].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await sb.rpc('api_reply_message', {
      p_org: orgId(), p_message: id, p_reply: replyBody, p_key: `rep-${(h >>> 0).toString(36)}`,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'reply_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data;
  }

  // ---------- coach hours and payroll ----------
  function monthBounds(month) {
    const base = month ? new Date(`${month}-01T00:00:00`) : new Date();
    const y = base.getFullYear();
    const m = base.getMonth();
    const pad = (n) => String(n).padStart(2, '0');
    const from = `${y}-${pad(m + 1)}-01`;
    const next = new Date(y, m + 1, 1);
    const to = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-01`;
    return { from, to, period: from };
  }

  async function coachHours(month) {
    const { from, to } = monthBounds(month);
    const { data, error } = await sb.from('coach_hours')
      .select('id,coach_id,work_date,hours,note,status,logged_by,approved_by,approved_at,edit_reason')
      .eq('org_id', orgId())
      .gte('work_date', from).lt('work_date', to)
      .order('work_date', { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async function saveCoachHours({ coachId, date, hours, note, reason }) {
    const { data, error } = await sb.rpc('save_coach_hours', {
      p_org: orgId(), p_coach: coachId || null, p_date: date,
      p_hours: hours, p_note: note || null, p_reason: reason || null,
    });
    if (error) throw error;
    return data;
  }

  async function approveCoachHours(id, approve, reason) {
    const { error } = await sb.rpc('approve_coach_hours', {
      p_id: id, p_approve: !!approve, p_reason: reason || null,
    });
    if (error) throw error;
  }

  async function payrollReport(month) {
    const { period } = monthBounds(month);
    const { data, error } = await sb.rpc('payroll_report', { p_org: orgId(), p_period: period });
    if (error) throw error;
    return data || { period, coaches: [], grand_total: 0 };
  }

  async function setCoachRate(coachId, rate, from) {
    const { error } = await sb.rpc('set_coach_rate', {
      p_org: orgId(), p_coach: coachId, p_rate: rate, p_from: from || null,
    });
    if (error) throw error;
  }

  async function addPayrollAdjustment({ coachId, month, kind, amount, reason }) {
    const { period } = monthBounds(month);
    const { data, error } = await sb.rpc('add_payroll_adjustment', {
      p_org: orgId(), p_coach: coachId, p_period: period, p_kind: kind,
      p_amount: amount, p_reason: reason,
    });
    if (error) throw error;
    return data;
  }

  async function exportRows(what, from, to) {
    const { data, error } = await sb.rpc('export_rows', {
      p_org: orgId(), p_what: what, p_from: from || null, p_to: to || null,
    });
    if (error) throw error;
    return data || [];
  }

  async function backupOrganization() {
    const { data, error } = await sb.rpc('backup_organization', { p_org: orgId() });
    if (error) throw error;
    return data || {};
  }

  // the file is the unit: one key derived from its rows, so previewing twice is
  // the same request and saving twice cannot import the same file twice
  function importKey(prefix, rows) {
    const seed = JSON.stringify(rows);
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    return `${prefix}-${rows.length}-${(h >>> 0).toString(36)}`;
  }

  async function importPreview(rows) {
    const { data, error } = await sb.rpc('api_import_preview', {
      p_org: orgId(), p_rows: rows, p_key: importKey('imp', rows),
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'preview_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data || { rows: [], total: 0, errors: 0, warnings: 0, ok: false };
  }

  async function importFamilies(rows) {
    const { data, error } = await sb.rpc('api_import_families', {
      p_org: orgId(), p_rows: rows, p_key: importKey('impf', rows),
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'import_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data || {};
  }

  async function unknownLevels() {
    const { data, error } = await sb.rpc('unknown_levels', { p_org: orgId() });
    if (error) throw error;
    return data || [];
  }

  async function mapLegacyLevels() {
    const { data, error } = await sb.rpc('map_legacy_levels', { p_org: orgId() });
    if (error) throw error;
    return data || {};
  }

  async function assignLevelName(text, levelId) {
    const { data, error } = await sb.rpc('assign_level_name', { p_org: orgId(), p_text: text, p_level_id: levelId });
    if (error) throw error;
    return data;
  }

  // ---- month close: the month is shut after payout, and reopening it needs a reason ----
  async function periodSummary(month) {
    const { period } = monthBounds(month);
    const { data, error } = await sb.rpc('period_summary', { p_org: orgId(), p_period: period });
    if (error) throw error;
    return data || { period, closed: false, coaches: [], log: [] };
  }

  async function closePeriod(month) {
    const { period } = monthBounds(month);
    const { data, error } = await sb.rpc('close_period', { p_org: orgId(), p_period: period });
    if (error) throw error;
    return data;
  }

  async function reopenPeriod(month, reason) {
    const { period } = monthBounds(month);
    const { data, error } = await sb.rpc('reopen_period', { p_org: orgId(), p_period: period, p_reason: reason });
    if (error) throw error;
    return data;
  }

  // ---- what needs attention today, computed by the database ----
  async function orgAlerts() {
    const { data, error } = await sb.rpc('org_alerts', { p_org: orgId() });
    if (error) throw error;
    return data || { expiring: [], unpaid: [], expiring_count: 0, unpaid_count: 0 };
  }

  // ---- branch against branch, one period ----
  async function branchCompare(from, to) {
    const { data, error } = await sb.rpc('branch_compare', { p_org: orgId(), p_from: from, p_to: to });
    if (error) throw error;
    return data || { branches: [] };
  }

  // ---- a coach missed a session: who covered it, and what it does to the money ----
  async function coachAbsences(from, to) {
    const { data, error } = await sb.rpc('coach_absences', { p_org: orgId(), p_from: from || null, p_to: to || null });
    if (error) throw error;
    return data || [];
  }

  async function logCoachAbsence({ groupId, date, absentId, substituteId, hours, reason }) {
    const { data, error } = await sb.rpc('log_coach_absence', {
      p_org: orgId(), p_group: groupId || null, p_date: date,
      p_absent: absentId, p_sub: substituteId || null, p_hours: hours, p_reason: reason,
    });
    if (error) throw error;
    return data;
  }

  async function deleteCoachAbsence(id) {
    const { error } = await sb.rpc('delete_coach_absence', { p_id: id });
    if (error) throw error;
  }

  // ---- the audit trail by person: who did what ----
  async function auditActorSummary(from, to) {
    const fromTs = from ? `${from}T00:00:00` : new Date(Date.now() - 30 * 864e5).toISOString();
    const toTs = to ? `${to}T23:59:59` : new Date().toISOString();
    const { data, error } = await sb.rpc('audit_actor_summary', { p_org: orgId(), p_from: fromTs, p_to: toTs });
    if (error) throw error;
    return data || [];
  }


  // ---- parent signup and the academy's link queue (0085) ----
  // The phone number is who a parent is: the email is derived from it and never shown.
  async function signUpParent({ fullName, phone, password }) {
    const email = (typeof ParentSignup !== 'undefined')
      ? ParentSignup.phoneToEmail(phone)
      : `p${String(phone).replace(/\D/g, '')}@parents.aquanex.app`;
    const { data, error } = await sb.auth.signUp({
      email, password,
      options: { data: { full_name: fullName, phone, parent: true } },
    });
    if (error) throw error;
    return data;
  }

  async function requestGuardianLink(code) {
    const { data, error } = await sb.rpc('request_guardian_link', { p_code: code });
    if (error) throw error;
    return data;
  }

  async function myLinkState() {
    const { data, error } = await sb.rpc('my_link_state');
    if (error) return { state: 'none', requests: [] };
    return data || { state: 'none', requests: [] };
  }

  async function issueLinkCode(swimmerId) {
    const { data, error } = await sb.rpc('api_issue_link_code', {
      p_org: orgId(), p_swimmer: swimmerId, p_days: 30,
    });
    if (error) throw error;
    return data;
  }

  async function linkRequests() {
    const { data, error } = await sb.from('guardian_requests')
      .select('id,status,created_at,full_name,phone,relation,swimmer_id,code_id,swimmers(full_name,level),swimmer_link_codes(code,expires_at,used_at)')
      .eq('org_id', orgId())
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) throw error;
    return data || [];
  }

  async function decideLinkRequest(requestId, approve, note) {
    const { data, error } = await sb.rpc('approve_guardian_link', {
      p_request: requestId, p_approve: Boolean(approve), p_note: note || null,
    });
    if (error) throw error;
    return data;
  }

  return {
    myNotifications, markNotificationsRead, notificationPrefs, saveNotificationPrefs,
    registerPushSubscription, removePushSubscription,
    sb, state, roles, isStaff, canManage, isOwner, can,
    monthBounds, periodSummary, closePeriod, reopenPeriod, orgAlerts, branchCompare,
    coachAbsences, logCoachAbsence, deleteCoachAbsence, auditActorSummary,
    coachHours, saveCoachHours, approveCoachHours, payrollReport, setCoachRate, addPayrollAdjustment,
    resetPassword, signIn, signUp, signOut, session, claimInvitations, loadMemberships, selectOrg, createOrganization,
    currentOrg, updateOrg, uploadLogo, branches, groups, swimmers, attendance, saveAttendance, dailyReport, sessionRoster, settleOwed, addSubstitute, packages, payments, members,
    addSwimmer, addGroup, addGroupWithSlot, addSlots, replaceSlots, addPackage, updatePackage, clearAttendanceDay, marks, addMark, skills, addSkillRating, assessmentPayload, saveAssessment, myPassport, coachName, questCertificate, verifyCertificate, addBranch, updateBranch, startSubscription, updateSubscription, recordPayment,
    reportPayload, mySubscriptionStates, balanceReport, subscriptionEvents, catchUpNotices, orgInvoiceSettings, updateSettings, saveOrgSettings, saveInvoiceFields, saveInvoiceNumbering, saveTax, changePassword, exportOrganization, deleteOrganization, deleteBranch, branchHours, saveBranchHours, expenses, addExpense, deleteExpense, refunds, addRefund, deleteRefund, rolePermissions, setRolePermission, myPermissions, swimmerOne, attendanceFor, passportPayload, subscriptionStates, subscriptionAction, sweepSubscriptions, setMemberActive, setMemberRole, updateMemberPhone, updateSlot, deleteSlot, syncSlots, memberContacts, saveContact, resetMemberPassword, slugAvailable, invites, cancelInvite, deletePayment, inviteMember, linkGuardian, joinGroup, addToGroup, removeFromGroup, groupAttendanceCount, updateSwimmer, deleteSwimmer, updateGroup, setActive, audit, auditFacets,
    exportRows, backupOrganization, importPreview, importFamilies, unknownLevels, mapLegacyLevels, assignLevelName,
    paymentsInRange, mySwimmer, adjustSubscription, balanceDiff, myPayments, myMessages, sendMessage, inbox, replyMessage,
    signUpParent, requestGuardianLink, myLinkState, issueLinkCode, linkRequests, decideLinkRequest,
  };
})();

// AQUANEX — small UI helpers: toasts, modal, formatting, escaping.

const UI = (() => {
  const toastWrap = () => {
    let el = document.querySelector('.toast-wrap');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast-wrap';
      document.body.appendChild(el);
    }
    return el;
  };

  function toast(message, kind = 'ok', ms = 3600) {
    const el = document.createElement('div');
    el.className = `toast${kind === 'error' ? ' error' : ''}`;
    el.textContent = message;
    toastWrap().appendChild(el);
    setTimeout(() => el.remove(), ms);
    // a refusal has to be readable where the person is looking: inside the open modal
    if (kind === 'error') {
      const body = document.querySelector('.modal-back .modal-body');
      if (body) {
        let box = body.querySelector('.modal-error');
        if (!box) {
          box = document.createElement('div');
          box.className = 'modal-error';
          box.setAttribute('role', 'alert');
          body.appendChild(box);
        }
        box.textContent = message;
      }
    }
  }

  // a list separator is punctuation, not a style: Arabic takes «،» and English takes ","
  function listSep() { return I18n.locale() === 'ar' ? '، ' : ', '; }

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function money(amount) {
    const n = Number(amount || 0);
    return n.toLocaleString(I18n.locale() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
      minimumFractionDigits: 0, maximumFractionDigits: 2,
    });
  }

  function num(n) {
    return Number(n || 0).toLocaleString(I18n.locale() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');
  }

  const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

  // day first, always. Arabic: 23 ديسمبر 2026 — English: 2 Dec 2026
  function date(value) {
    if (!value) return '—';
    const d = value instanceof Date ? value : new Date(String(value).length === 10 ? `${value}T00:00:00` : value);
    if (Number.isNaN(d.getTime())) return String(value);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    // wrapped in Unicode isolates so the parts never reorder inside RTL text
    // an Arabic date is read right to left: an LTR isolate made the year come first
    if (I18n.locale() === 'ar') return `\u2067${day} ${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}\u2069`;
    const enMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `\u2066${d.getDate()} ${enMonths[d.getMonth()]} ${d.getFullYear()}\u2069`;
  }

  // 'YYYY-MM' -> 'ديسمبر 2026' (ar) / 'December 2026' (en)
  function monthYear(ym) {
    const [y, m] = String(ym).split('-').map(Number);
    if (!y || !m) return String(ym);
    if (I18n.locale() === 'ar') return `\u2067${AR_MONTHS[m - 1]} ${y}\u2069`;
    return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  }

  // 12-hour clock, as people read it: "5:00 م" / "5:00 PM". Latin digits everywhere.
  function time(value) {
    if (!value) return '';
    const [hRaw, mRaw] = String(value).split(':');
    const h = Number(hRaw);
    const m = String(mRaw || '00').padStart(2, '0');
    if (Number.isNaN(h)) return String(value);
    const h12 = h % 12 === 0 ? 12 : h % 12;
    const suffix = I18n.locale() === 'ar' ? (h < 12 ? 'ص' : 'م') : (h < 12 ? 'AM' : 'PM');
    return `\u2066${h12}:${m}\u2069 ${suffix}`;
  }

  // a range reads as one phrase in the reading direction: "من 20 إلى 26 ديسمبر 2026"
  function dateRange(fromISO, toISO) {
    if (!fromISO || !toISO) return '—';
    const a = date(fromISO);
    const b = date(toISO);
    if (I18n.locale() === 'ar') {
      const ma = String(a).replace(/[\u2066-\u2069]/g, '').split(' ');
      const mb = String(b).replace(/[\u2066-\u2069]/g, '').split(' ');
      if (ma[1] === mb[1] && ma[2] === mb[2]) {
        return `\u2067${I18n.t('common.fromDay')} ${ma[0]} ${I18n.t('common.toDay')} ${mb[0]} ${mb[1]} ${mb[2]}\u2069`;
      }
      return `\u2067${I18n.t('common.fromDay')} ${a} ${I18n.t('common.toDay')} ${b}\u2069`;
    }
    return `${a} – ${b}`;
  }

  // numbers inside RTL text keep their own order: "3 / 12", never "12 / 3"
  function ratio(a, b) {
    return `<span dir="ltr">${num(a)} / ${num(b)}</span>`;
  }


  // Counted nouns, done once. Arabic needs four shapes: 1 / 2 / 3-10 / 11+.
  const NOUNS = {
    sessions: { ar: ['تمرين واحد', 'تمرينان', '{n} تمارين', '{n} تمرين'], en: ['1 session', '2 sessions', '{n} sessions', '{n} sessions'] },
    payments: { ar: ['دفعة واحدة', 'دفعتان', '{n} دفعات', '{n} دفعة'], en: ['1 payment', '2 payments', '{n} payments', '{n} payments'] },
    swimmers: { ar: ['سباح واحد', 'سباحان', '{n} سباحين', '{n} سباح'], en: ['1 swimmer', '2 swimmers', '{n} swimmers', '{n} swimmers'] },
    coaches: { ar: ['مدرب واحد', 'مدربان', '{n} مدربين', '{n} مدرب'], en: ['1 coach', '2 coaches', '{n} coaches', '{n} coaches'] },
    groups: { ar: ['مجموعة واحدة', 'مجموعتان', '{n} مجموعات', '{n} مجموعة'], en: ['1 group', '2 groups', '{n} groups', '{n} groups'] },
    branches: { ar: ['فرع واحد', 'فرعان', '{n} فروع', '{n} فرع'], en: ['1 branch', '2 branches', '{n} branches', '{n} branches'] },
    children: { ar: ['سبّاح واحد', 'سبّاحان', '{n} سبّاحين', '{n} سبّاح'], en: ['1 child', '2 children', '{n} children', '{n} children'] },
    messages: { ar: ['رسالة واحدة', 'رسالتان', '{n} رسائل', '{n} رسالة'], en: ['1 message', '2 messages', '{n} messages', '{n} messages'] },
    seats: { ar: ['مكان واحد', 'مكانان', '{n} أماكن', '{n} مكان'], en: ['1 seat', '2 seats', '{n} seats', '{n} seats'] },
    // a session a subscription pays for, a row on a sheet, a week on the schedule
    sessionUnits: { ar: ['حصة واحدة', 'حصتان', '{n} حصص', '{n} حصة'], en: ['1 session', '2 sessions', '{n} sessions', '{n} sessions'] },
    rows: { ar: ['صف واحد', 'صفّان', '{n} صفوف', '{n} صف'], en: ['1 row', '2 rows', '{n} rows', '{n} rows'] },
    days: { ar: ['يوم واحد', 'يومان', '{n} أيام', '{n} يوم'], en: ['1 day', '2 days', '{n} days', '{n} days'] },
    weeks: { ar: ['أسبوع واحد', 'أسبوعان', '{n} أسابيع', '{n} أسبوع'], en: ['1 week', '2 weeks', '{n} weeks', '{n} weeks'] },
    subs: { ar: ['اشتراك واحد', 'اشتراكان', '{n} اشتراكات', '{n} اشتراك'], en: ['1 subscription', '2 subscriptions', '{n} subscriptions', '{n} subscriptions'] },
    guardians: { ar: ['ولي أمر واحد', 'وليّان', '{n} أولياء أمر', '{n} ولي أمر'], en: ['1 guardian', '2 guardians', '{n} guardians', '{n} guardians'] },
    minutes: { ar: ['دقيقة واحدة', 'دقيقتان', '{n} دقائق', '{n} دقيقة'], en: ['1 minute', '2 minutes', '{n} minutes', '{n} minutes'] },
    // a row in the attendance register — what a coach marked, not a session on a package
    attendanceRecords: { ar: ['تسجيل حضور واحد', 'تسجيلا حضور', '{n} تسجيلات حضور', '{n} تسجيل حضور'], en: ['1 attendance record', '2 attendance records', '{n} attendance records', '{n} attendance records'] },
    drills: { ar: ['تمرين واحد', 'تمرينان', '{n} تمارين', '{n} تمرين'], en: ['1 session', '2 sessions', '{n} sessions', '{n} sessions'] },
  };

  // Arabic counts in four shapes (0/1 · 2 · 3-10 · 11+), English in two. Every counted
  // noun in the interface goes through here, so "5 حصة" cannot happen again.
  function plural(n, forms) {
    const num = Number(n) || 0;
    const ar = I18n.locale() === 'ar';
    const pick = (k) => {
      const side = forms && forms[ar ? 'ar' : 'en'];
      return side && side[k] != null ? side[k] : null;
    };
    let key;
    if (num === 0) key = pick('zero') != null ? 'zero' : 'one';
    else if (num === 1) key = 'one';
    else if (num === 2) key = 'two';
    else if (num >= 3 && num <= 10) key = 'few';
    else key = 'many';
    const text = pick(key) ?? pick('many') ?? pick('one') ?? '';
    return text.replace('{n}', num.toLocaleString('en-US'));
  }

  function count(n, noun) {
    const forms = NOUNS[noun];
    if (!forms) return `${Number(n) || 0} ${noun}`;
    return plural(n, {
      ar: { zero: forms.ar[3], one: forms.ar[0], two: forms.ar[1], few: forms.ar[2], many: forms.ar[3] },
      en: { zero: forms.en[3], one: forms.en[0], two: forms.en[1], few: forms.en[2], many: forms.en[3] },
    });
  }

  function initials(name) {
    const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
    return parts.map((p) => p[0]).join('').toUpperCase();
  }

  function age(birthDate) {
    if (!birthDate) return '—';
    const b = new Date(birthDate);
    const now = new Date();
    let a = now.getFullYear() - b.getFullYear();
    const m = now.getMonth() - b.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < b.getDate())) a--;
    return a;
  }

  // where the keyboard was before the modal opened, so closing puts it back there
  let modalReturnFocus = null;

  function openModal({ title, body, confirmLabel, onConfirm, danger }) {
    closeModal();
    modalReturnFocus = document.activeElement;
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head">
          <h2>${esc(title)}</h2>
          <div class="spacer"></div>
          <button class="btn btn-icon btn-ghost" data-close aria-label="close">✕</button>
        </div>
        <div class="modal-body">${body}</div>
        <div class="modal-foot">
          <button class="btn btn-ghost" data-close>${esc(I18n.t('common.cancel'))}</button>
          ${confirmLabel ? `<button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${esc(confirmLabel)}</button>` : ''}
        </div>
      </div>`;
    document.body.appendChild(back);
    back.addEventListener('click', (e) => {
      if (e.target === back || e.target.closest('[data-close]')) closeModal();
    });
    // the keyboard goes into the dialog, and Escape gets out of it
    const focusables = () => [...back.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')]
      .filter((el) => el.getBoundingClientRect().width > 0);
    const first = focusables()[0];
    // a destructive dialog starts on cancel: a stray Enter must not delete anything
    const safe = danger ? back.querySelector('.modal-foot [data-close]') : null;
    if (safe) safe.focus();
    else if (first) first.focus();
    back.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeModal(); }
    });
    const confirm = back.querySelector('[data-confirm]');
    if (confirm && onConfirm) {
      confirm.addEventListener('click', async () => {
        confirm.disabled = true;
        try { await onConfirm(back); }
        catch (err) {
          // a server refusal is not a dead button: say what it refused, inside the modal
          const text = errorText(err);
          const foot = back.querySelector('.modal-error');
          if (foot) foot.remove();
          const box = document.createElement('div');
          box.className = 'modal-error';
          box.setAttribute('role', 'alert');
          box.textContent = text;
          back.querySelector('.modal-body').appendChild(box);
          toast(text, 'error');
        } finally { confirm.disabled = false; }
      });
    }
    return back;
  }

  function closeModal() {
    const open = document.querySelectorAll('.modal-back');
    if (!open.length) return;
    open.forEach((el) => el.remove());
    // focus comes back to the control that opened the dialog, not to the top of the page
    const back = modalReturnFocus;
    modalReturnFocus = null;
    if (back && document.contains(back) && typeof back.focus === 'function') back.focus();
  }

  // A few sentences are a promise, not a translation: if a key is renamed or a
  // dictionary fails to load, the person still has to read what happened. These
  // live beside the codes they answer and never depend on i18n/.
  const FIXED_ERRORS = {
    not_allowed_settings: {
      ar: 'الإعدادات دي للمالك بس. اطلب من المالك يعدّلها، أو خلّيه يفتح «تعديل الإعدادات» للمدير من صلاحيات الأدوار.',
      en: 'Settings belong to the owner. Ask the owner to change them, or to open "edit settings" for managers in the role permissions.',
    },
    group_full_or_closed: {
      ar: 'المجموعة دي مكتملة أو مقفولة. سجّل السبّاح في مجموعة تانية.',
      en: 'This group is full or closed. Put the swimmer in another group.',
    },
    group_full: {
      ar: 'المجموعة دي مكتملة — كبّر سعتها أو سجّل السبّاح في مجموعة تانية.',
      en: 'This group is full — raise its capacity or put the swimmer in another group.',
    },
  };

  function fixedError(code) {
    const entry = FIXED_ERRORS[code];
    if (!entry) return null;
    return entry[I18n.locale()] || entry.ar;
  }

  function errorText(err) {
    const raw = String(err?.message || err || '');
    const code = String(err?.code || '');
    // codes whose sentence must survive a dictionary change come first, and the
    // longer code wins: 'not_allowed_settings' must not be read as 'not_allowed'
    for (const key of Object.keys(FIXED_ERRORS)) if (raw.includes(key)) return fixedError(key);
    const known = ['org_slug_taken', 'org_slug_invalid', 'org_name_invalid', 'group_full',
      'capacity_below_enrolled', 'last_owner', 'owner_only', 'role_invalid', 'member_not_found',
      'bad_invoice_prefix', 'bad_invoice_next', 'group_not_found', 'org_not_found', 'confirm_mismatch',
      'bad_invoice_fields', 'bad_session_minutes', 'bad_tax_rate', 'branch_in_use', 'branch_not_found', 'branch_exists', 'name_too_short', 'package_exists', 'bad_sessions', 'bad_price', 'bad_validity',
      'group_exists', 'bad_capacity', 'bad_day', 'bad_time', 'slot_not_found', 'group_name_required',
      'days_required', 'not_authenticated', 'org_locale_invalid', 'reason_required',
      'subscription_not_found', 'unknown_action',
      // capability codes first: they are more specific than the bare 'not_allowed'
      'not_allowed_payments_delete', 'not_allowed_team', 'not_allowed_reports',
      'not_allowed', 'email_invalid', 'email_taken', 'group_full_or_closed'];
    for (const key of known) if (raw.includes(key)) return I18n.t(`errors.${key}`);
    // a suspended account is not a wrong password: saying «wrong password» sends the person
    // round the reset loop for an account the academy switched off
    if (/user is banned|banned|suspended|account.*(disabled|blocked)|user_banned/i.test(raw)) return I18n.t('errors.account_suspended');
    if (/Invalid login credentials/i.test(raw)) return I18n.t('errors.auth_invalid');
    if (/already registered/i.test(raw)) return I18n.t('errors.email_taken');
    if (/Password should be at least/i.test(raw)) return I18n.t('errors.password_short');
    if (/Failed to fetch|NetworkError|Load failed/i.test(raw)) return I18n.t('errors.network');
    // PostgREST / Postgres shapes the user should never read raw
    if (code === 'PGRST116' || /Cannot coerce the result to a single JSON object/i.test(raw)) return I18n.t('errors.noData');
    if (code === 'PGRST301' || /JWT expired|invalid claim/i.test(raw)) return I18n.t('errors.session');
    if (code === '42501' || /row-level security|permission denied/i.test(raw)) return I18n.t('errors.forbidden');
    if (code === '23505' || /duplicate key value/i.test(raw)) return I18n.t('errors.duplicate');
    if (code === '23503' || /foreign key/i.test(raw)) return I18n.t('errors.inUse');
    if (code === '23502' || /null value in column/i.test(raw)) return I18n.t('errors.required');
    if (code === '22P02' || /invalid input syntax/i.test(raw)) return I18n.t('errors.badValue');
    if (code === '23514' || /violates check constraint/i.test(raw)) return I18n.t('errors.badValue');
    // last resort: if it still looks technical, say something plain in Arabic
    if (/[A-Za-z]{4,}/.test(raw) && !/[\u0600-\u06FF]/.test(raw)) {
      console.warn('[aquanex] unmapped error:', raw);
      return I18n.t('errors.generic');
    }
    return raw || I18n.t('common.error');
  }

  function badgeFor(status) {
    const map = { present: 'present', absent: 'absent', excused: 'excused' };
    return `<span class="badge badge-${map[status] || 'neutral'}">${esc(I18n.t(`attendance.${status}`))}</span>`;
  }

  function localISO(d = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function localMonth(d = new Date()) {
    return localISO(d).slice(0, 7);
  }

  function localClock(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  const GROUP_COLORS = ['#0879D9', '#8B5CF6', '#0E9F6E', '#C98A00', '#D92D20', '#0EA5B7'];
  function groupColor(key) {
    const str = String(key || '');
    let h = 0;
    for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) % 9973;
    return GROUP_COLORS[h % GROUP_COLORS.length];
  }

  function downloadCSV(filename, rows) {
    const cell = (v) => `"${String(v === null || v === undefined ? '' : v).replace(/"/g, '""')}"`;
    const body = rows.map((r) => r.map(cell).join(',')).join('\r\n');
    const blob = new Blob(['\ufeff' + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function doPrint(html) {
    let area = document.getElementById('print-area');
    if (!area) {
      area = document.createElement('div');
      area.id = 'print-area';
      document.body.appendChild(area);
    }
    area.innerHTML = html;
    document.body.classList.add('printing');
    const done = () => {
      document.body.classList.remove('printing');
      setTimeout(() => { area.innerHTML = ''; }, 300);
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(done, 4000);
  }

  // never block the session: show the paper first, print only when asked

  // dates read day/month/year everywhere in the product; the database keeps ISO
  function dmy(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `\u2066${m[3]}/${m[2]}/${m[1]}\u2069` : '';
  }

  // day and month only, still isolated: slicing the full dmy() would cut into its isolate
  function dayMonth(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `\u2066${m[3]}/${m[2]}\u2069` : '';
  }

  function parseDmy(text) {
    // a field filled by dmy() carries the RTL isolates; they are invisible, not part of the date
    const s = String(text || '').replace(/[\u2066-\u2069\u200e\u200f]/g, '').trim();
    if (!s) return null;
    const ok = (y, mo, d) => {
      const dt = new Date(y, mo - 1, d, 12);
      return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
    };
    // both orders are accepted: the field shows dd/mm/yyyy, but a pasted 2026-12-01 works too
    const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (iso) {
      const y = Number(iso[1]); const mo = Number(iso[2]); const d = Number(iso[3]);
      return ok(y, mo, d) ? `${iso[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
    }
    const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (m) {
      const d = Number(m[1]);
      const mo = Number(m[2]);
      const y = Number(m[3]);
      if (!ok(y, mo, d)) return null;               // 31/02 is not a date
      return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const [y, mo, d] = s.split('-').map(Number);
      return ok(y, mo, d) ? s : null;
    }
    return null;
  }

  // a text field that takes dd/mm/yyyy on every browser, in every locale
  // the value inside an input is read back by parseDmy, so it goes in plain: the isolates dmy()
  // adds for display made every prefilled field unparseable (attendance could not be saved)
  function dmyPlain(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
  }

  function dateInput({ name = '', role = '', value = '', style = '' } = {}) {
    const attrs = [
      'class="input"',
      name ? `name="${name}"` : '',
      role ? `data-role="${role}"` : '',
      'dir="ltr"',
      'inputmode="numeric"',
      'autocomplete="off"',
      `placeholder="${esc(I18n.t('common.dateHint'))}"`,
      `value="${esc(value ? dmyPlain(value) : '')}"`,
      style ? `style="${style}"` : '',
    ].filter(Boolean).join(' ');
    return `<input ${attrs}>`;
  }

  // two swimmers can share a name, so a picker says which one it means: the level first,
  // then the group, then the guardian, then the age
  function swimmerLabel(s) {
    if (!s) return '';
    const group = ((s.groups || [])[0] || {}).name || '';
    const guardian = ((s.guardianList || [])[0] || {}).full_name || '';
    const bit = s.level || group || guardian || (s.birth_date ? `${age(s.birth_date)}` : '');
    return bit ? `${s.full_name} — ${bit}` : s.full_name;
  }

  function printHtml(html, title) {
    openModal({
      title: title || I18n.t('common.printPreview'),
      body: `<div class="print-preview">${html}</div>`,
      confirmLabel: I18n.t('common.print'),
      onConfirm: () => doPrint(html),
    });
  }

  // one listener for the whole page: Escape always closes the topmost dialog
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.querySelector('.modal-back')) { e.preventDefault(); closeModal(); }
  });

  return { groupColor, listSep, downloadCSV, swimmerLabel, plural, printHtml, toast, esc, money, num, ratio, date, dateRange, monthYear, time, initials, age, count, dmy, parseDmy, dayMonth, dateInput, openModal, closeModal, doPrint, errorText, badgeFor, localISO, localMonth, localClock };
})();

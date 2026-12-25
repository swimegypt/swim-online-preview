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
  }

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
    if (I18n.locale() === 'ar') return `\u2066${day} ${AR_MONTHS[d.getMonth()]} \u200E${d.getFullYear()}\u2069`;
    const enMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `\u2066${d.getDate()} ${enMonths[d.getMonth()]} ${d.getFullYear()}\u2069`;
  }

  // 'YYYY-MM' -> 'ديسمبر 2026' (ar) / 'December 2026' (en)
  function monthYear(ym) {
    const [y, m] = String(ym).split('-').map(Number);
    if (!y || !m) return String(ym);
    if (I18n.locale() === 'ar') return `\u2066${AR_MONTHS[m - 1]} ${y}\u2069`;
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

  // numbers inside RTL text keep their own order: "3 / 12", never "12 / 3"
  function ratio(a, b) {
    return `<span dir="ltr">${num(a)} / ${num(b)}</span>`;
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

  function openModal({ title, body, confirmLabel, onConfirm, danger }) {
    closeModal();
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
    const confirm = back.querySelector('[data-confirm]');
    if (confirm && onConfirm) {
      confirm.addEventListener('click', async () => {
        confirm.disabled = true;
        try { await onConfirm(back); } finally { confirm.disabled = false; }
      });
    }
    return back;
  }

  function closeModal() {
    document.querySelectorAll('.modal-back').forEach((el) => el.remove());
  }

  function errorText(err) {
    const raw = String(err?.message || err || '');
    const known = ['org_slug_taken', 'org_slug_invalid', 'org_name_invalid', 'group_full',
      'not_allowed', 'email_invalid', 'email_taken'];
    for (const key of known) if (raw.includes(key)) return I18n.t(`errors.${key}`);
    if (/Invalid login credentials/i.test(raw)) return I18n.t('errors.auth_invalid');
    if (/already registered/i.test(raw)) return I18n.t('errors.email_taken');
    if (/Password should be at least/i.test(raw)) return I18n.t('errors.password_short');
    if (/Failed to fetch|NetworkError/i.test(raw)) return I18n.t('errors.network');
    return raw || I18n.t('common.error');
  }

  function badgeFor(status) {
    const map = { present: 'present', absent: 'absent', excused: 'excused' };
    return `<span class="badge badge-${map[status] || 'neutral'}">${esc(I18n.t(`attendance.${status}`))}</span>`;
  }

  return { toast, esc, money, num, ratio, date, monthYear, time, initials, age, openModal, closeModal, errorText, badgeFor };
})();

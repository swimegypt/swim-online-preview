// AQUANEX — Smart Timer: one clock, the swimmers in the set, and times that
// land in the passport instead of on a piece of paper.
//
// The rule the screen must not break: a time is only ever written against the
// swimmer whose button was pressed, and the save says what happened to every
// row — saved, already there, or failed — never a silent half-save.
const Timer = (() => {
  const MAX_SWIM = 12;          // one set is one coach and a dozen swimmers
  const MIN_SECONDS = 0.5;      // under this it is a mis-tap, not a swim

  const t = (key, fallback) => {
    try {
      if (typeof I18n !== 'undefined' && I18n && typeof I18n.t === 'function') {
        const v = I18n.t(`timer.${key}`);
        if (typeof v === 'string' && v !== `timer.${key}` && v !== '') return v;
      }
    } catch (e) { /* no i18n on this page: keep the Arabic */ }
    return fallback;
  };

  const words = () => ({
    title: t('title', 'Smart Timer — ساعة المدرب'),
    subtitle: t('subtitle', 'ساعة واحدة للسِت، وكل زمن بيتحفظ في جواز صاحبه'),
    stroke: t('strokeLabel', 'النوع'), distance: t('distance', 'المسافة'),
    pool: t('pool', 'طول الحمام'), poolUnknown: t('poolUnknown', 'غير محدد'),
    m: t('m', 'م'), date: t('date', 'التاريخ'),
    start: t('start', 'ابدأ'), stop: t('stop', 'وقف'), reset: t('reset', 'تصفير'),
    saveAll: t('saveAll', 'حفظ الكل'), save: t('save', 'حفظ'),
    clock: t('clock', 'الزمن'), swimmer: t('swimmer', 'السبّاح'),
    pick: t('pick', 'اختار السبّاحين اللي في السِت'),
    search: t('search', 'دوّر على اسم'),
    running: t('running', 'شغالة'), stopped: t('stopped', 'واقفة'),
    empty: t('empty', 'مفيش سبّاحين في السِت لسه'),
    draft: t('draft', 'جاهز للحفظ'), saved: t('saved', 'اتحفظ'),
    duplicate: t('duplicate', 'كان محفوظ قبل كده'), failed: t('failed', 'فشل'),
    tooShort: t('tooShort', 'الزمن قصير جدًا — ابدأ الساعة الأول'),
    capped: t('capped', 'السِت بياخد ١٢ سبّاح بالكتير'),
    savedCount: t('savedCount', 'زمن في السِت'),
    passport: t('passport', 'الجواز'),
    resetAsk: t('resetAsk', 'في أزمنة لسه ما اتحفظتش. أصفّر؟'),
    already: t('already', 'السبّاح ده اتسجل خلاص في السِت ده'),
    nothing: t('nothing', 'مفيش أزمنة جاهزة للحفظ'),
    noSwimmer: t('noSwimmer', 'اختار سبّاح واحد على الأقل'),
    badDate: t('badDate', 'التاريخ مش مفهوم — اكتبه يوم/شهر/سنة'),
    futureDate: t('futureDate', 'مش ممكن تسجل زمن بتاريخ في المستقبل'),
  });

  // the clock lives outside the DOM: leaving the screen and coming back does
  // not stop a set that is still swimming
  const S = {
    running: false,
    start: 0,
    stopped: 0,
    rows: [],
    stroke: 'free',
    distance: 100,
    pool: '',
    date: '',
    tick: null,
  };

  const clock = (seconds) => {
    const s = Number(seconds);
    if (!Number.isFinite(s) || s <= 0) return '00.00';
    const m = Math.floor(s / 60);
    const rest = s - m * 60;
    const sec = Math.floor(rest);
    const hundredths = Math.round((rest - sec) * 100);
    const secText = String(sec).padStart(2, '0');
    const hText = String(hundredths).padStart(2, '0');
    return m > 0 ? `${m}:${secText}.${hText}` : `${secText}.${hText}`;
  };

  const elapsed = () => {
    if (!S.running) return S.stopped;
    return (performance.now() - S.start) / 1000;
  };

  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // the system writes dates day/month/year everywhere; the browser's own date
  // control follows the machine locale, so the field is the system's own
  const dmy = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
  };
  const parseDmy = (text) => {
    if (typeof UI !== 'undefined' && UI && typeof UI.parseDmy === 'function') return UI.parseDmy(text);
    const t = String(text || '').replace(/[\u2066-\u2069\u200e\u200f]/g, '').trim();
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t) || /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
    if (!m) return null;
    const [y, mo, d] = m[1].length === 4 ? [m[1], m[2], m[3]] : [m[3], m[2], m[1]];
    const dt = new Date(Number(y), Number(mo) - 1, Number(d), 12);
    if (dt.getFullYear() !== Number(y) || dt.getMonth() !== Number(mo) - 1 || dt.getDate() !== Number(d)) return null;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  const dateField = (value) => {
    if (typeof UI !== 'undefined' && UI && typeof UI.dateInput === 'function') {
      return UI.dateInput({ role: 'tm-date', value });
    }
    return `<input class="input" dir="ltr" inputmode="numeric" data-role="tm-date" placeholder="dd/mm/yyyy" value="${esc(dmy(value))}">`;
  };

  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  function render(data, ctx = {}) {
    const label = words();
    const swimmers = (data.swimmers || []).filter((s) => s.is_active !== false);
    if (!S.date) S.date = today();
    const inSet = S.rows.map((r) => r.swimmer_id);
    const picked = new Set(inSet);

    const options = swimmers
      .slice()
      .sort((a, b) => String(a.full_name).localeCompare(String(b.full_name)))
      .map((s) => `<button type="button" class="tm-pick ${picked.has(s.id) ? 'on' : ''}" data-swimmer="${esc(s.id)}"
          ${picked.has(s.id) ? 'disabled' : ''}>${esc(s.full_name)}</button>`).join('');

    const rows = S.rows.length ? S.rows.map((r) => `<tr data-row="${esc(r.swimmer_id)}">
        <td>${esc(r.name)}</td>
        <td class="num"><b>${esc(clock(r.seconds))}</b></td>
        <td class="tm-status" data-status="${esc(r.swimmer_id)}">${statusChip(r.status, label)}</td>
        <td><a class="btn btn-ghost" href="#/passport/${esc(r.swimmer_id)}">${esc(label.passport)}</a></td>
      </tr>`).join('')
      : `<tr><td colspan="4" class="muted">${esc(label.empty)}</td></tr>`;

    return `<style>
      /* minmax(0,1fr) and min-width:0 keep a wide table from pushing the whole
         page sideways in English, where the overflow lands on the right */
      .tm { display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr); }
      .tm > * { min-width: 0; }
      /* the English title is longer than the Arabic one: let it wrap instead of
         running off a phone screen */
      .tm .between { min-width: 0; }
      .tm .section-title { display: block; min-width: 0; width: 100%; }
      .tm .section-title h1 { white-space: normal; overflow-wrap: anywhere; }
      .tm .section-title .muted { display: block; white-space: normal; overflow-wrap: anywhere; }
      .tm-clock-wrap { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .tm-clock { font-size: 44px; font-weight: 800; line-height: 1; letter-spacing: 1px; font-variant-numeric: tabular-nums; }
      .tm-state { font-size: 12px; }
      .tm-state.on { color: #ffb020; }
      .tm-buttons { display: flex; gap: 8px; flex-wrap: wrap; }
      .tm-picks { display: flex; gap: 6px; flex-wrap: wrap; max-height: 200px; overflow: auto; }
      .tm-pick { border: 1px solid rgba(159,182,201,.28); background: transparent; color: inherit;
        border-radius: 999px; padding: 6px 12px; font-size: 13px; cursor: pointer; }
      .tm-pick.on { opacity: .45; cursor: default; }
      .tm-table { width: 100%; border-collapse: collapse; font-size: 13px; }
      .tm-table th, .tm-table td { padding: 7px 6px; border-bottom: 1px solid rgba(159,182,201,.18); text-align: start; }
      .tm-scroll { overflow-x: auto; }
      .tm-chip { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; white-space: nowrap; }
      .tm-chip-draft { background: rgba(159,182,201,.16); color: var(--muted, #9fb6c9); }
      .tm-chip-saved { background: rgba(56,224,255,.14); color: #38e0ff; }
      .tm-chip-duplicate { background: rgba(255,176,32,.16); color: #ffb020; }
      .tm-chip-failed { background: rgba(255,96,96,.16); color: #ff7b7b; }
    </style>
    <div class="tm">
      <div class="between wrap">
        <div class="section-title">
          <h1>${esc(label.title)}</h1>
          <span class="muted">${esc(label.subtitle)}</span>
        </div>
      </div>

      <div class="card card-pad">
        <div class="tm-clock-wrap">
          <div>
            <div class="tm-clock" id="tm-clock">${esc(clock(elapsed()))}</div>
            <div class="tm-state ${S.running ? 'on' : ''}" id="tm-state">${esc(S.running ? label.running : label.stopped)}</div>
          </div>
          <div class="tm-buttons">
            <button class="btn" id="tm-start" ${S.running ? 'disabled' : ''}>${esc(label.start)}</button>
            <button class="btn btn-ghost" id="tm-reset">${esc(label.reset)}</button>
          </div>
        </div>
        <div class="form-row" style="margin-top:12px">
          <div class="field"><label>${esc(label.stroke)}</label>
            <select class="select" id="tm-stroke">
              ${['free', 'back', 'breast', 'fly', 'im'].map((k) => `<option value="${k}" ${S.stroke === k ? 'selected' : ''}>${esc(t('stroke.' + k, k))}</option>`).join('')}
            </select></div>
          <div class="field"><label>${esc(label.distance)}</label>
            <select class="select" id="tm-distance">
              ${[25, 50, 100, 200, 400].map((d) => `<option value="${d}" ${Number(S.distance) === d ? 'selected' : ''}>${d} ${esc(label.m)}</option>`).join('')}
            </select></div>
          <div class="field"><label>${esc(label.pool)}</label>
            <select class="select" id="tm-pool">
              <option value="" ${S.pool === '' ? 'selected' : ''}>${esc(label.poolUnknown)}</option>
              <option value="25" ${S.pool === '25' ? 'selected' : ''}>25 ${esc(label.m)}</option>
              <option value="50" ${S.pool === '50' ? 'selected' : ''}>50 ${esc(label.m)}</option>
            </select></div>
          <div class="field"><label>${esc(label.date)}</label>
            ${dateField(S.date)}</div>
        </div>
      </div>

      <div class="card card-pad">
        <h3>${esc(label.pick)}</h3>
        <input class="input" id="tm-search" placeholder="${esc(label.search)}" style="margin-bottom:8px">
        <div class="tm-picks" id="tm-picks">${options || `<span class="muted">${esc(label.empty)}</span>`}</div>
      </div>

      <div class="card card-pad">
        <div class="between wrap" style="margin-bottom:8px">
          <h3>${esc(label.clock)}</h3>
          <button class="btn" id="tm-save">${esc(label.saveAll)}</button>
        </div>
        <div class="tm-scroll">
          <table class="tm-table">
            <thead><tr><th>${esc(label.swimmer)}</th><th>${esc(label.clock)}</th><th></th><th></th></tr></thead>
            <tbody id="tm-rows">${rows}</tbody>
          </table>
        </div>
        <p class="muted" id="tm-note" style="margin-top:8px"></p>
      </div>
    </div>`;
  }

  function statusChip(status, label) {
    const text = { draft: label.draft, saved: label.saved, duplicate: label.duplicate, failed: label.failed }[status] || label.draft;
    return `<span class="tm-chip tm-chip-${esc(status)}">${esc(text)}</span>`;
  }

  function mount(view, data, ctx = {}) {
    const label = words();
    const API = (typeof window !== 'undefined' && window.API) || (ctx && ctx.API);
    const toast = (typeof UI !== 'undefined' && UI.toast) ? UI.toast : () => {};
    const swimmers = (data.swimmers || []).filter((s) => s.is_active !== false);
    const byId = new Map(swimmers.map((s) => [s.id, s]));

    if (S.tick) { clearInterval(S.tick); S.tick = null; }
    const clockEl = view.querySelector('#tm-clock');
    const stateEl = view.querySelector('#tm-state');
    const note = view.querySelector('#tm-note');

    const paintClock = () => {
      if (!clockEl) return;
      clockEl.textContent = clock(elapsed());
      if (stateEl) {
        stateEl.textContent = S.running ? label.running : label.stopped;
        stateEl.className = `tm-state ${S.running ? 'on' : ''}`;
      }
    };
    if (S.running) S.tick = setInterval(paintClock, 50);

    const startBtn = view.querySelector('#tm-start');
    if (startBtn) startBtn.addEventListener('click', () => {
      S.running = true;
      S.start = performance.now();
      startBtn.disabled = true;
      paintClock();
      if (S.tick) clearInterval(S.tick);
      S.tick = setInterval(paintClock, 50);
    });

    const resetBtn = view.querySelector('#tm-reset');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      const unsaved = S.rows.some((r) => r.status === 'draft');
      if (unsaved && !window.confirm(label.resetAsk)) return;
      S.running = false;
      S.stopped = 0;
      S.rows = S.rows.filter((r) => r.status !== 'draft');
      S.start = 0;
      if (S.tick) { clearInterval(S.tick); S.tick = null; }
      if (typeof ctx.refresh === 'function') ctx.refresh();
    });

    // the settings stick: a re-render keeps the set's stroke, distance and length
    const bind = (id, key, cast) => {
      const el = view.querySelector(id);
      if (!el) return;
      el.addEventListener('change', () => { S[key] = cast ? cast(el.value) : el.value; });
    };
    bind('#tm-stroke', 'stroke');
    bind('#tm-distance', 'distance', Number);
    bind('#tm-pool', 'pool');
    const dateEl = view.querySelector('[data-role="tm-date"]');
    if (dateEl) dateEl.addEventListener('change', () => {
      const iso = parseDmy(dateEl.value);
      if (!iso) { toast(label.badDate, 'error'); dateEl.value = dmy(S.date); return; }
      if (iso > today()) { toast(label.futureDate, 'error'); dateEl.value = dmy(S.date); return; }
      S.date = iso;
      dateEl.value = dmy(iso);
    });

    const search = view.querySelector('#tm-search');
    if (search) search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      for (const b of view.querySelectorAll('.tm-pick')) {
        const s = byId.get(b.dataset.swimmer);
        const name = s ? String(s.full_name).toLowerCase() : '';
        b.style.display = !q || name.includes(q) ? '' : 'none';
      }
    });

    // a pick is a stop: everyone starts together, each swimmer is stopped as
    // they touch the wall, and the time belongs to the button that was pressed
    for (const b of view.querySelectorAll('.tm-pick')) {
      b.addEventListener('click', () => {
        const id = b.dataset.swimmer;
        const s = byId.get(id);
        if (!s) return;
        if (S.rows.some((r) => r.swimmer_id === id)) { toast(label.already, 'error'); return; }
        if (S.rows.length >= MAX_SWIM) { toast(label.capped, 'error'); return; }
        if (!S.running) { toast(label.tooShort, 'error'); return; }
        const seconds = Math.round(elapsed() * 100) / 100;
        if (seconds < MIN_SECONDS) { toast(label.tooShort, 'error'); return; }
        S.rows.push({ swimmer_id: id, name: s.full_name, seconds, status: 'draft' });
        if (typeof ctx.refresh === 'function') ctx.refresh();
      });
    }

    const saveBtn = view.querySelector('#tm-save');
    if (saveBtn) saveBtn.addEventListener('click', async () => {
      const drafts = S.rows.filter((r) => r.status === 'draft');
      if (!drafts.length) { toast(label.nothing, 'error'); return; }
      saveBtn.disabled = true;
      let saved = 0; let dup = 0; let failed = 0;
      for (const r of drafts) {
        const cell = view.querySelector(`[data-status="${r.swimmer_id}"]`);
        try {
          const res = await API.addMark({
            swimmer_id: r.swimmer_id,
            stroke: S.stroke,
            distance_m: Number(S.distance),
            seconds: r.seconds,
            recorded_on: S.date || today(),
            kind: 'trial',
            meet_name: null,
            pool_length: S.pool ? Number(S.pool) : null,
          });
          if (res && res.duplicate === true) { r.status = 'duplicate'; dup += 1; }
          else { r.status = 'saved'; saved += 1; }
        } catch (err) {
          r.status = 'failed';
          failed += 1;
        }
        if (cell) cell.innerHTML = statusChip(r.status, label);
      }
      saveBtn.disabled = false;
      if (note) {
        note.textContent = `${saved} ${label.saved} · ${dup} ${label.duplicate} · ${failed} ${label.failed}`;
      }
      toast(failed ? label.failed : label.saved, failed ? 'error' : undefined);
    });

    paintClock();
  }

  return { render, mount, clock, elapsed, _state: S };
})();

if (typeof window !== 'undefined') window.Timer = Timer;
if (typeof module !== 'undefined' && module.exports) module.exports = Timer;

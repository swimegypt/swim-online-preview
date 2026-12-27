// AQUANEX — the coach screen, the design Claude made.
//
// The chat, the source block, the chips, and the states the design names:
// empty, searching, error, daily limit, and an answer the coach refuses.
// The answers themselves come from Coach.answer() — the guide and the club's
// own rows — and the page number and date under each answer are the guide's,
// read out of the file by tools/build-coach-kb.mjs.
const CoachApp = (() => {
  const t = (key, fallback) => {
    try {
      if (typeof I18n !== 'undefined' && I18n && typeof I18n.t === 'function') {
        const v = I18n.t(`coach.${key}`);
        if (typeof v === 'string' && v !== `coach.${key}` && v !== '') return v;
      }
    } catch (e) { /* no i18n: keep the Arabic */ }
    return fallback;
  };

  const W = () => ({
    title: t('title', 'مساعد AQUANEX'),
    parent: t('roleParent', 'ولي أمر'),
    coach: t('roleCoach', 'مدرب'),
    swimmerOf: t('swimmerOf', 'ابني السبّاح'),
    swimmerIn: t('swimmerIn', 'سبّاح من مجموعتي'),
    emptyTitle: t('emptyTitle', 'اسأل عن سبّاحك أو عن السباحة'),
    emptyCoach: t('emptyCoach', 'اسأل عن تمرين أو سبّاح من مجموعتك'),
    emptyNote: t('emptyNote', 'كل إجابة يظهر معها مصدرها.'),
    searching: t('searching', 'أبحث في المراجع…'),
    errorTitle: t('errorTitle', 'تعذّر الوصول إلى المساعد'),
    errorNote: t('errorNote', 'سؤالك محفوظ.'),
    retry: t('retry', 'أعد المحاولة'),
    limitTitle: t('limitTitle', 'انتهى حد الأسئلة العامة اليوم'),
    limitNote: t('limitNote', 'حاول غدًا بعد 10:00 ص. أسئلة الحضور والأزمنة ما زالت تعمل.'),
    placeholder: t('placeholder', 'اكتب سؤالًا عن السباحة'),
    send: t('send', 'إرسال'),
    footer: t('footer', 'لا تكتب أسماء أو معلومات شخصية. المساعد لا يقدّم نصيحة طبية.'),
    fromGuide: t('fromGuide', 'من دليل الأكاديمية'),
    fromClub: t('fromClub', 'من بيانات النادي'),
    notAnswered: t('notAnswered', 'لم تتم الإجابة'),
    source: t('source', 'المصدر'),
    page: t('page', 'صفحة'),
    updated: t('updated', 'آخر تحديث'),
    askCoach: t('askCoach', 'أرسل سؤالك للمدرب'),
  });

  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // the design's own styles, scoped to .coach so the workspace theme leaves them alone
  const css = `
  #view > .coach, .coach { --n:#071D35; --b:#0879D9; --bg:#F4F8FC; --mu:#52667F; --w:#8a5100; --sh:0 6px 20px #071d3514;
    position:fixed !important; inset:0; background:var(--bg); color:var(--n); overflow:hidden;
    font:15px/1.6 "IBM Plex Sans Arabic", system-ui, sans-serif; }
  .coach * { box-sizing:border-box; margin:0; }
  .coach .app { max-width:760px; height:100%; margin:auto; display:flex; flex-direction:column; }
  .coach header { display:flex; gap:8px; align-items:center; padding:10px 16px 6px; }
  .coach header b { font-size:16px; font-weight:700; white-space:nowrap; }
  .coach header .brand { font-size:12px; letter-spacing:.28em; color:var(--mu); direction:ltr; margin-inline-end:auto; }
  .coach header button { min-height:36px; padding:0 12px; font-size:13px; border:1px solid #d5e3f0; border-radius:12px;
    background:#fff; color:var(--n); cursor:pointer; }
  .coach header button[aria-pressed="true"] { background:var(--n); color:#fff; }
  .coach .who { display:flex; gap:8px; align-items:center; padding:0 16px 8px; font-size:13px; color:var(--mu); }
  .coach .who b { color:var(--n); font-weight:700; }
  .coach .sub { display:flex; gap:8px; padding:0 16px 8px; }
  .coach .sub select { flex:1; font:inherit; min-height:44px; border:1px solid #d5e3f0; border-radius:14px;
    background:#fff; color:var(--n); padding:0 12px; }
  .coach main { flex:1; overflow:auto; padding:8px 16px; -webkit-overflow-scrolling:touch; }
  .coach .q, .coach .a, .coach .st { border-radius:14px; padding:12px 14px; margin-bottom:12px; }
  .coach .q { background:var(--b); color:#fff; width:fit-content; max-width:80%; margin-inline-start:auto; }
  .coach .a { background:#fff; box-shadow:var(--sh); max-width:92%; }
  .coach .a.club { border-inline-start:4px solid var(--b); }
  .coach .a.no, .coach .a.medical, .coach .a.refuse { background:#fff4e0; }
  .coach .tag { display:block; font-size:12px; font-weight:700; color:var(--mu); margin-bottom:4px; }
  .coach .a.no .tag, .coach .a.medical .tag, .coach .a.refuse .tag { color:var(--w); }
  .coach .src { border:1px solid #d5e3f0; border-radius:10px; padding:8px 10px; margin-top:8px; font-size:13px; }
  .coach .src summary { cursor:pointer; min-height:28px; font-weight:700; }
  .coach blockquote { color:var(--mu); border-inline-start:2px solid var(--b); padding-inline-start:8px; margin:6px 0 0; }
  .coach .big { font-size:28px; font-weight:700; display:block; }
  .coach .st { text-align:center; background:#fff; box-shadow:var(--sh); }
  .coach .st b { display:block; margin-bottom:4px; }
  .coach .st p { color:var(--mu); font-size:14px; }
  .coach .sk { height:72px; background:#dfe9f3; border-radius:14px; margin-bottom:12px; }
  .coach .chips { display:flex; gap:8px; overflow-x:auto; padding:4px 16px; }
  .coach .chips button { flex:none; font:inherit; font-size:13px; min-height:40px; padding:0 12px; cursor:pointer;
    border:1px solid #d5e3f0; border-radius:14px; background:#fff; color:var(--n); }
  .coach form { display:flex; gap:8px; padding:8px 16px calc(8px + env(safe-area-inset-bottom)); }
  .coach form input { flex:1; min-width:0; font:inherit; min-height:48px; padding:0 12px; border:1px solid #d5e3f0;
    border-radius:14px; background:#fff; color:var(--n); }
  .coach form button { min-height:48px; padding:0 18px; border:0; border-radius:14px; background:var(--b); color:#fff;
    font:inherit; font-weight:700; cursor:pointer; }
  .coach footer { font-size:12px; color:var(--mu); text-align:center; padding:0 16px 6px; }
  .coach :disabled { opacity:.5; }
  .coach :focus-visible { outline:3px solid var(--b); }
  .coach .retry { font:inherit; min-height:44px; padding:0 16px; border:1px solid var(--n); border-radius:14px;
    background:#fff; color:var(--n); cursor:pointer; }
  `;

  // the conversation lives as long as the screen does
  let log = [];
  let state = 'ok';
  let role = 'parent';

  const swimmerOf = (data) => (data && data.card && data.card.swimmer) || null;

  const groupOf = (data) => {
    const s = swimmerOf(data);
    const g = s && (data.card.groups || [])[0];
    if (!g) return '';
    return [g.name, g.branch].filter(Boolean).join(' · ');
  };

  function header() {
    const w = W();
    return `<header>
      <b>${esc(w.title.replace('AQUANEX', '').trim())}</b><span class="brand">AQUANEX</span>
      <button data-role="parent" aria-pressed="${role === 'parent'}">${esc(w.parent)}</button>
      <button data-role="coach" aria-pressed="${role === 'coach'}">${esc(w.coach)}</button>
    </header>
    <div class="who"><b><bdi>${esc((swimmerOf(data_) && String(swimmerOf(data_).full_name || '').split(' ')[0]) || '—')}</bdi></b>
      <span>${esc(groupOf(data_) || '')}</span></div>`;
  }

  let data_ = null;

  function bubble(a) {
    const w = W();
    const cls = a.kind === 'kb' ? 'kb' : a.kind === 'club' ? 'club' : a.kind;
    const refused = a.kind === 'medical' || a.kind === 'refuse' || a.kind === 'notfound';
    const tag = a.kind === 'kb' ? w.fromGuide : (a.kind === 'club' ? a.tag : w.notAnswered);
    // the quote is there to show where the words came from; when the answer is
    // already those words, printing them twice says nothing new
    const quote = a.source && a.source.quote && !String(a.text).includes(a.source.quote.trim()) ? a.source.quote : '';
    const src = a.source ? `<details class="src" open><summary>${esc(w.source)}: ${esc(a.source.doc)}، ${esc(w.page)} <bdi dir="ltr">${esc(String(a.source.page))}</bdi> — ${esc(w.updated)} <bdi dir="ltr">${esc(a.source.updated)}</bdi></summary>
      ${quote ? `<blockquote>${esc(quote)}</blockquote>` : ''}</details>` : '';
    return `<div class="a ${esc(cls)}">${refused ? `<span class="tag">${esc(w.notAnswered)}</span>` : `<span class="tag">${esc(tag)}</span>`}
      ${a.figure ? `<span class="big"><bdi dir="ltr">${esc(a.figure)}</bdi></span>` : ''}
      <div>${esc(a.text).replace(/\n/g, '<br>')}</div>${src}</div>`;
  }

  function body() {
    const w = W();
    if (state === 'load') return `<div class="sk"></div><p>${esc(w.searching)}</p>`;
    if (state === 'error') {
      return `<div class="st"><b>${esc(w.errorTitle)}</b><p>${esc(w.errorNote)}</p></div>
        <button class="retry" data-retry>${esc(w.retry)}</button>`;
    }
    if (state === 'limit') {
      return `<div class="st"><b>${esc(w.limitTitle)}</b><p>${esc(w.limitNote)}</p></div>`;
    }
    if (!log.length) {
      return `<div class="st"><b>${esc(role === 'coach' ? w.emptyCoach : w.emptyTitle)}</b><p>${esc(w.emptyNote)}</p></div>`;
    }
    return log.map((x) => `<div class="q">${esc(x.q)}</div>${bubble(x.a)}`).join('');
  }

  function render(data, ctx = {}) {
    data_ = data || {};
    if (ctx.role) role = ctx.role;
    state = ctx.state || 'ok';
    if (ctx.reset) log = [];
    const w = W();
    return `<div class="coach"><style>${css}</style><div class="app">
      ${header()}
      <main id="coach-log" aria-live="polite">${body()}</main>
      <div class="chips" id="coach-chips">${(typeof Coach !== 'undefined' ? Coach.suggestions(role) : [])
        .map((c) => `<button type="button" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <form id="coach-form"><input id="coach-in" placeholder="${esc(w.placeholder)}" aria-label="${esc(w.placeholder)}" maxlength="300">
        <button type="submit" id="coach-go">${esc(w.send)}</button></form>
      <footer>${esc(w.footer)}</footer>
    </div></div>`;
  }

  function mount(view, data, ctx = {}) {
    data_ = data || data_;
    const redraw = () => {
      const logBox = view.querySelector('#coach-log');
      if (logBox) logBox.innerHTML = body();
      const chips = view.querySelector('#coach-chips');
      if (chips) chips.innerHTML = (typeof Coach !== 'undefined' ? Coach.suggestions(role) : [])
        .map((c) => `<button type="button" data-chip="${esc(c)}">${esc(c)}</button>`).join('');
      const logEl = view.querySelector('#coach-log');
      if (logEl) logEl.scrollTop = logEl.scrollHeight;
    };

    const ask = (question) => {
      const q = String(question || '').trim();
      if (!q) return;
      const s = swimmerOf(data_);
      const answer = Coach.answer(q, {
        role,
        swimmer: s ? { name: String(s.full_name || '').split(' ')[0] } : null,
        attendance: (data_ && data_.card && data_.card.attendance) || [],
        marks: (data_ && data_.marks) || [],
        now: new Date(),
      });
      log.push({ q, a: answer });
      const input = view.querySelector('#coach-in');
      if (input) input.value = '';
      redraw();
    };

    const form = view.querySelector('#coach-form');
    if (form) form.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = view.querySelector('#coach-in');
      ask(input ? input.value : '');
    });

    view.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-chip]');
      if (chip) { ask(chip.dataset.chip); return; }
      const roleBtn = e.target.closest('[data-role]');
      if (roleBtn) {
        role = roleBtn.dataset.role;
        log = [];
        view.querySelectorAll('[data-role]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.role === role)));
        redraw();
        return;
      }
      if (e.target.closest('[data-retry]')) { state = 'ok'; redraw(); }
    });
  }

  // re-draws the same screen in one of the states the design names, keeping the
  // swimmer and the conversation: used by the review shots and by nothing else
  function renderState(next, ctx = {}) {
    if (ctx.reset) log = [];
    return render(data_ || {}, { ...ctx, state: next });
  }

  return { render, mount, renderState, _state: () => state, _log: () => log };
})();

if (typeof window !== 'undefined') window.CoachApp = CoachApp;

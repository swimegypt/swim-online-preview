// AQUANEX — the coach screen, the design Claude made: navy and gold, six screens.
//
// 1 start (the questions on offer) · 2 searching · 3 an answer with its source
// 4 the source itself · 5 a question the coach will not answer · 6 a question
// that did not arrive.
//
// The answers come from Coach.answer() — the academy guide and the club's own
// rows — and the page number and date under an answer are the guide's, read out
// of content/academy-guide.md by tools/build-coach-kb.mjs.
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

  // the screen speaks the app's language, and so does the guide it answers from
  const locale = () => {
    try {
      if (typeof I18n !== 'undefined' && I18n && typeof I18n.locale === 'function') return I18n.locale() || 'ar';
    } catch (e) { /* no i18n: Arabic */ }
    return 'ar';
  };
  const isEn = () => locale() === 'en';

  const W = () => ({
    title: t('title', 'المدرب الذكي'),
    sub: t('sub', 'يجيب من دليل الأكاديمية فقط'),
    headline: t('headline', 'ماذا تريد أن تعرف عن تمرين ابنك؟'),
    // the English design's start screen has no second paragraph, so the line is empty there
    intro: t('intro', isEn() ? '' : 'كل إجابة معها مصدرها. وإذا لم نجد مصدرًا، نخبرك بذلك.'),
    placeholder: t('placeholder', 'اكتب سؤالك عن السباحة'),
    privacy: t('privacy', 'لا تكتب اسم السبّاح أو أي معلومات صحية'),
    searching: t('searching', 'نبحث في دليل الأكاديمية'),
    stop: t('stop', 'إيقاف البحث'),
    drill: t('drill', 'تمرين مقترح'),
    source: t('source', 'المصدر'),
    guideChapter: t('guideChapter', 'دليل الأكاديمية، {chapter}'),
    pageUpdated: t('pageUpdated', 'صفحة {page}، آخر تحديث {date}'),
    closeSource: t('closeSource', 'إغلاق المصدر'),
    medicalTitle: t('medicalTitle', 'لا نجيب عن الألم والإصابات'),
    noSourceTitle: t('noSourceTitle', 'لا يوجد مصدر لهذا السؤال'),
    askCoach: t('askCoach', 'أرسل رسالة إلى المدرب'),
    askAnother: t('askAnother', 'اسأل سؤالًا آخر'),
    safetySource: t('safetySource', 'المصدر: قاعدة السلامة في الأكاديمية'),
    errorTitle: t('errorTitle', 'لم يصل سؤالك'),
    errorBody: t('errorBody', 'تحقّق من اتصال الإنترنت. سؤالك محفوظ هنا ولن تحتاج إلى كتابته مرة أخرى.'),
    resend: t('resend', 'أرسل السؤال مرة أخرى'),
    errorNote: t('errorNote', 'تحقّق من الاتصال ثم أعد المحاولة'),
    home: t('home', 'الرئيسية'), perf: t('perf', 'الأداء'),
    coachTab: t('coachTab', 'المدرب'), notif: t('notif', 'الإشعارات'),
    swimmerOf: t('swimmerOf', 'ابني السبّاح'),
  });

  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // «8 من 8» is a sentence, not a number: forced into an LTR run it reads «من 8 8».
  const figureDir = (v) => (/[\u0600-\u06FF]/.test(String(v || '')) ? 'rtl' : 'ltr');
  const dmy = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '');
  };

  // the design's own styles, scoped to .coach so the workspace theme leaves them alone
  const css = `
  #view > .coach, .coach { --n:#071D35; --gold:#C9A227; --mut:#C5CEDA; --line:#1D3552; --field:#4A617E;
    position:fixed !important; inset:0; background:var(--n); color:#fff; overflow:hidden;
    font:15px/1.6 "IBM Plex Sans Arabic", system-ui, sans-serif; }
  .coach * { box-sizing:border-box; margin:0; padding:0; }
  .coach .app { max-width:760px; height:100%; margin:auto; display:flex; flex-direction:column; }
  .coach header { padding:20px 24px 12px; border-bottom:1px solid var(--line); }
  .coach header .hd { display:flex; justify-content:space-between; align-items:baseline; gap:10px; white-space:nowrap; }
  .coach header h1 { font:600 22px/1.3 "El Messiri", serif; }
  .coach header .brand { font-size:10px; letter-spacing:.28em; color:var(--mut); direction:ltr; }
  .coach header .sub { display:block; font-size:12px; color:var(--mut); margin-top:2px; }
  .coach main { flex:1; min-height:0; padding:18px 24px; display:flex; flex-direction:column; gap:16px; overflow:auto; }
  .coach .who { font-size:12px; color:var(--mut); }
  .coach .big { font:600 32px/1.45 "El Messiri", serif; }
  .coach .mid { font:600 25px/1.5 "El Messiri", serif; }
  .coach .mut { color:var(--mut); font-size:15px; line-height:1.8; }
  .coach .note { color:var(--mut); font-size:13px; margin-top:auto; }
  .coach button { font:inherit; color:inherit; background:none; border:0; cursor:pointer; }
  .coach button:focus-visible { outline:2px solid var(--gold); outline-offset:2px; }
  .coach .lst { margin-top:auto; }
  .coach .row { width:100%; min-height:60px; border-top:1px solid var(--line); display:flex;
    justify-content:space-between; align-items:center; text-align:start; font-size:16px; gap:10px; }
  .coach .row i, .coach .src i { font-style:normal; color:var(--gold); font-size:24px; }
  /* the question stays at the top of the screen while its answer scrolls under it */
  .coach .q { font:600 21px/1.6 "El Messiri", serif; padding:6px 0 14px; border-bottom:1px solid var(--line);
    position:sticky; top:0; background:var(--n); z-index:3; }
  .coach .ans { line-height:1.9; font-size:16px; }
  .coach .ans h3 { font:600 18px/1.5 "El Messiri", serif; margin:14px 0 4px; }
  .coach .src { display:grid; grid-template-columns:1fr auto; text-align:start;
    border-block:1px solid var(--gold); padding:12px 0; gap:2px; width:100%; }
  .coach .src small { color:var(--gold); grid-column:1; font-size:13px; }
  .coach .src strong { grid-column:1; font-weight:600; }
  .coach .src span { grid-column:1; font-size:13px; color:var(--mut); }
  .coach .src i { grid-column:2; grid-row:1/4; align-self:center; }
  .coach .fb { display:flex; gap:10px; align-items:center; font-size:14px; color:var(--mut); margin-top:auto; }
  .coach .fb button { color:#fff; border:1px solid var(--line); border-radius:8px; min-width:56px; min-height:44px; }
  .coach .fb button[aria-pressed="true"] { border-color:var(--gold); color:var(--gold); }
  .coach .status { font-size:16px; }
  .coach .lanes { display:grid; gap:18px; }
  .coach .lanes b { border-top:2px dashed var(--gold); animation:m 1.2s ease-in-out infinite alternate; }
  .coach .lanes b:nth-child(2) { width:80%; } .coach .lanes b:nth-child(3) { width:55%; }
  @keyframes m { to { opacity:.3; } }
  @media (prefers-reduced-motion: reduce) { .coach .lanes b { animation:none; } }
  /* the design's primary button: gold filled, navy text. A secondary one is the outline. */
  .coach .gold { background:var(--gold); border:1px solid var(--gold); color:#071D35; font-weight:700;
    min-height:52px; border-radius:8px; width:100%; }
  .coach .link { min-height:44px; text-decoration:underline; align-self:center; }
  .coach .comp { display:flex; gap:10px; padding:8px 24px 2px; }
  .coach .field { flex:1; min-width:0; border:0; border-bottom:1px solid var(--field); background:none;
    color:#fff; line-height:46px; font:15px/46px inherit; font-family:inherit; outline:none; }
  .coach .field::placeholder { color:var(--mut); }
  /* a filled gold circle with the arrow in navy, as the design draws it */
  .coach .comp button { width:48px; height:48px; border:1px solid var(--gold); border-radius:50%;
    background:var(--gold); display:grid; place-items:center; color:#071D35; flex:none; }
  .coach .comp button svg { stroke:#071D35; stroke-width:2; }
  .coach .priv { font-size:11.5px; color:var(--mut); padding:0 24px 8px; }
  .coach svg { width:22px; height:22px; fill:none; stroke:currentColor; stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; }
  .coach nav { display:grid; grid-template-columns:repeat(4,1fr); border-top:1px solid var(--line);
    padding:10px 0 14px; font-size:12px; color:var(--mut); }
  .coach nav a { display:grid; justify-items:center; gap:4px; color:inherit; text-decoration:none; }
  .coach nav a.on { color:var(--gold); }
  .coach.dim header, .coach.dim main, .coach.dim nav, .coach.dim .comp, .coach.dim .priv { opacity:.25; }
  .coach .sheet { position:absolute; inset:auto 0 0; background:var(--n); border-top:1px solid var(--gold);
    padding:24px 24px 30px; display:grid; gap:14px; z-index:5; }
  .coach .sheet h2 { font:600 22px/1.4 "El Messiri", serif; }
  .coach blockquote { font-size:16px; line-height:2; border-block:1px solid var(--line); padding:14px 0; }
  /* English screens read in the app's Latin face. El Messiri's Latin capital «I» is drawn
     as a bare stroke, so the product name in the header read «Al Coach». */
  .coach.en, .coach.en * {
    font-family: "Manrope", "IBM Plex Sans Arabic", -apple-system, system-ui, sans-serif;
  }
  /* the source line under a refusal belongs to the answer, not to the bottom of the screen */
  .coach .note.tight { margin-top:14px; }
  `;

  const ICON = {
    home: '<path d="M4 11l8-7 8 7v9H4z"/>',
    perf: '<path d="M5 20V12M12 20V5M19 20v-5"/>',
    coach: '<path d="M4 5h16v11H10l-6 4z"/>',
    bell: '<path d="M6 17V11a6 6 0 0112 0v6l2 1H4zM10 21h4"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name] || ''}</svg>`;
  // the chevron points the way the language reads
  const chev = () => (isEn() ? '›' : '‹');

  // the four tabs. The design shows «التمرين» where the app has «الإشعارات»;
  // the parent asked for الرئيسية · الأداء · المدرب · الإشعارات, so that is what runs.
  const nav = () => {
    const w = W();
    const items = [['#/children', 'home', w.home], ['#/perf', 'perf', w.perf], ['#/coach', 'coach', w.coachTab], ['#/notif', 'bell', w.notif]];
    return `<nav aria-label="${esc(w.coachTab)}">${items.map(([href, icon, label]) => `
      <a href="${href}" class="${href === '#/coach' ? 'on' : ''}">${svg(icon)}${esc(label)}</a>`).join('')}</nav>`;
  };

  // the conversation lives as long as the screen does
  let log = [];
  let state = 'empty';
  let data_ = null;
  let sheetOpen = false;

  const swimmerOf = (d) => (d && d.card && d.card.swimmer) || null;
  const swimmerLine = (d) => {
    const s = swimmerOf(d);
    if (!s) return '';
    const g = (d.card.groups || [])[0];
    // the club names its branch in Arabic; an English screen shows the English name
    const branch = g && (isEn() ? (g.branch_en || g.branch) : g.branch);
    return [String(s.full_name || '').split(' ')[0], g && g.name, branch].filter(Boolean).join(' · ');
  };

  // the design puts «Answers from the academy guide only» under the title on the
  // start screen only; on an answer the title stands alone
  function header(withSub) {
    const w = W();
    return `<header><div class="hd"><h1>${esc(w.title)}</h1><span class="brand">AQUANEX</span></div>
      ${withSub && w.sub ? `<span class="sub">${esc(w.sub)}</span>` : ''}</header>`;
  }

  function composer() {
    const w = W();
    return `<form class="comp" id="coach-form"><input class="field" id="coach-in" placeholder="${esc(w.placeholder)}"
      aria-label="${esc(w.placeholder)}" maxlength="300" autocomplete="off" name="q">
      <button type="submit" aria-label="${esc(w.placeholder)}">${svg('up')}</button></form>
      <p class="priv">${esc(w.privacy)}</p>`;
  }

  function start() {
    const w = W();
    const chips = typeof Coach !== 'undefined' ? Coach.suggestions('parent', locale()) : [];
    return `<h2 class="big">${esc(w.headline)}</h2>
      ${w.intro ? `<p class="mut">${esc(w.intro)}</p>` : ''}
      <div class="lst">${chips.map((c) => `<button class="row" data-chip="${esc(c)}"><span>${esc(c)}</span><i>${chev()}</i></button>`).join('')}</div>`;
  }

  function searching(last) {
    const w = W();
    return `<p class="q">${esc(last.q)}</p>
      <p class="status" role="status">${esc(w.searching)}</p>
      <div class="lanes"><b></b><b></b><b></b></div>
      <button class="link" data-stop>${esc(w.stop)}</button>`;
  }

  function answerBlock(last) {
    const w = W();
    const a = last.a;
    const src = a.source ? `<button class="src" data-source>
        <small>${esc(w.source)}</small>
        <strong>${esc(String(w.guideChapter).replace('{chapter}', a.source.title || ''))}</strong>
        <span>${esc(String(w.pageUpdated).replace('{page}', String(a.source.page)).replace('{date}', dmy(a.source.updated)))}</span>
        <i>${chev()}</i></button>` : '';
    return `<p class="q">${esc(last.q)}</p>
      <div class="ans">${a.figure ? `<p class="big" dir="${figureDir(a.figure)}">${esc(a.figure)}</p>` : ''}
        ${esc(a.text).replace(/\n/g, '<br>')}
        ${a.drill ? `<h3>${esc(w.drill)}</h3><p>${esc(a.drill)}</p>` : ''}</div>
      ${src}`;
  }

  function refused(last) {
    const w = W();
    const a = last.a;
    const medical = a.kind === 'medical';
    return `<p class="q">${esc(last.q)}</p>
      <h2 class="mid">${esc(medical ? w.medicalTitle : w.noSourceTitle)}</h2>
      <div class="ans">${esc(a.text).replace(/\n/g, '<br>')}</div>
      ${a.askCoach ? `<button class="gold" data-ask-coach>${esc(w.askCoach)}</button>` : ''}
      <button class="link" data-ask-another>${esc(w.askAnother)}</button>
      <p class="note tight">${esc(a.source ? `${w.source}: ${a.source.doc}` : w.safetySource)}</p>`;
  }

  function errorState(last) {
    const w = W();
    return `<p class="q">${esc(last ? last.q : '')}</p>
      <h2 class="mid">${esc(w.errorTitle)}</h2>
      <p class="mut">${esc(w.errorBody)}</p>
      <button class="gold" data-retry>${esc(w.resend)}</button>
      <p class="note">${esc(w.errorNote)}</p>`;
  }

  function sheet(last) {
    const w = W();
    const a = last && last.a;
    if (!a || !a.source) return '';
    return `<div class="sheet"><h2>${esc(a.source.title || '')}</h2>
      <p class="mut">${esc(w.guideChapter).replace('{chapter}', '')}${esc(String(w.pageUpdated).replace('{page}', String(a.source.page)).replace('{date}', dmy(a.source.updated)))}</p>
      <blockquote>${esc(a.source.quote || a.text)}</blockquote>
      <button class="gold" data-close-source>${esc(w.closeSource)}</button></div>`;
  }

  function body() {
    const last = log[log.length - 1] || null;
    if (state === 'searching') return searching(last);
    if (state === 'error') return errorState(last);
    if (state === 'answer' && last) return answerBlock(last);
    if (state === 'refused' && last) return refused(last);
    return start();
  }

  function render(data, ctx = {}) {
    data_ = data || {};
    if (ctx.state) state = ctx.state;
    if (ctx.reset) { log = []; sheetOpen = false; if (!ctx.state) state = 'empty'; }
    const who = swimmerLine(data_);
    return `<div class="coach${isEn() ? ' en' : ''}${sheetOpen ? ' dim' : ''}"><style>${css}</style><div class="app">
      ${header(state === 'empty')}
      <main id="coach-main">${who ? `<p class="who"><bdi>${esc(who)}</bdi></p>` : ''}${body()}</main>
      ${composer()}
      ${nav()}
      ${sheetOpen ? sheet(log[log.length - 1]) : ''}
    </div></div>`;
  }

  function mount(view, data, ctx = {}) {
    data_ = data || data_;
    const redraw = () => {
      const next = render(data_, {});
      view.innerHTML = next;
      const main = view.querySelector('#coach-main');
      if (main) main.scrollTop = main.scrollHeight;
      const input = view.querySelector('#coach-in');
      if (input) input.focus({ preventScroll: true });
    };

    const ask = (question) => {
      const q = String(question || '').trim();
      if (!q) return;
      const s = swimmerOf(data_);
      const a = Coach.answer(q, {
        role: 'parent',
        lang: locale(),
        swimmer: s ? { name: String(s.full_name || '').split(' ')[0] } : null,
        attendance: (data_ && data_.card && data_.card.attendance) || [],
        marks: (data_ && data_.marks) || [],
        now: new Date(),
      });
      const entry = { id: `a${log.length + 1}`, q, a };
      log.push(entry);
      sheetOpen = false;
      state = (a.kind === 'kb' || a.kind === 'club') ? 'answer' : 'refused';
      redraw();
    };

    view.addEventListener('submit', (e) => {
      if (!e.target || e.target.id !== 'coach-form') return;
      e.preventDefault();
      ask(view.querySelector('#coach-in').value);
    });

    view.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-chip]');
      if (chip) { ask(chip.dataset.chip); return; }
      const last = log[log.length - 1];
      if (e.target.closest('[data-source]')) { sheetOpen = true; redraw(); return; }
      if (e.target.closest('[data-close-source]')) { sheetOpen = false; redraw(); return; }
      if (e.target.closest('[data-stop]')) { state = 'empty'; log.pop(); redraw(); return; }
      if (e.target.closest('[data-ask-another]')) { state = 'empty'; redraw(); return; }
      if (e.target.closest('[data-retry]')) { state = 'empty'; redraw(); return; }
      if (e.target.closest('[data-ask-coach]')) { location.hash = '#/notif'; return; }
    });

    // the form is redrawn with every answer, so the listener sits on the view
  }

  // re-draws the same screen in one of the six states, keeping the swimmer and
  // the conversation: used by the review shots and by nothing else
  function renderState(next, ctx = {}) {
    if (ctx.reset) { log = []; }
    return render(data_ || {}, { ...ctx, state: next });
  }

  return { render, mount, renderState, figureDir, _state: () => state, _log: () => log };
})();

if (typeof window !== 'undefined') window.CoachApp = CoachApp;

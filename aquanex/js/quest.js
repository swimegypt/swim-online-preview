// AQUANEX — SwimQuest: one swimmer's path, step by step, and the certificate
// at the end of a level.
//
// What the screen is allowed to say: only what the ratings actually hold. The
// club rates four strokes, 1 to 5 stars, in the monthly evaluation — so those
// four are the steps. A step is done at 4 stars, and the level is done when all
// four are done. Nothing is averaged into a number that hides a weak stroke.
const Quest = (() => {
  const STROKES = ['free', 'back', 'breast', 'fly'];
  const PASS = 4;                 // the club's bar for a level: 4 stars on every stroke

  const t = (key, fallback) => {
    try {
      if (typeof I18n !== 'undefined' && I18n && typeof I18n.t === 'function') {
        const v = I18n.t(`quest.${key}`);
        if (typeof v === 'string' && v !== `quest.${key}` && v !== '') return v;
      }
    } catch (e) { /* no i18n: keep the Arabic */ }
    return fallback;
  };

  const words = () => ({
    title: t('title', 'SwimQuest — مسار التعلّم'),
    subtitle: t('subtitle', 'كل مهارة خطوة، والمستوى بيخلص لما الأربعة يوصلوا ٤ نجوم'),
    level: t('level', 'المستوى'), noLevel: t('noLevel', 'من غير مستوى'),
    done: t('done', 'خلصت'), missing: t('missing', 'ناقص'),
    notRated: t('notRated', 'لسه ما اتقيمتش'),
    progress: t('progress', 'المستوى'),
    next: t('next', 'اللي ناقص دلوقتي'),
    allDone: t('allDone', 'المستوى خلص — الشهادة جاهزة'),
    nothingMissing: t('nothingMissing', 'مفيش حاجة ناقصة في المستوى ده'),
    certificate: t('certificate', 'الشهادة'),
    print: t('print', 'طباعة / حفظ PDF'),
    back: t('back', 'رجوع للمسار'),
    stars: t('stars', 'نجوم'),
    assessedOn: t('assessedOn', 'آخر تقييم'),
    never: t('never', 'مفيش تقييم'),
    certTitle: t('certTitle', 'شهادة إتمام مستوى'),
    certLine: t('certLine', 'أتم بنجاح متطلبات'),
    certBy: t('certBy', 'المدرب المسؤول'),
    certDate: t('certDate', 'التاريخ'),
    passport: t('passport', 'الجواز'),
    empty: t('empty', 'مفيش تقييمات لهذا السبّاح لسه — المسار بيبدأ من أول تقييم'),
    strokeFree: t('stroke.free', 'حرة'), strokeBack: t('stroke.back', 'ظهر'),
    strokeBreast: t('stroke.breast', 'صدر'), strokeFly: t('stroke.fly', 'فراشة'),
    m: t('m', 'م'),
    progressCount: t('progressCount', '{done} من {total}'),
    certLocked: t('certLocked', 'الشهادة بتفتح لما الأربعة يوصلوا ٤ نجوم'),
  });

  // the fraction is a phrase, not a fraction: «٢ من ٤» reads right in Arabic,
  // while «2 / 4» gets flipped by bidi into «4 / 2»
  const count = (done, total, label) => String(label.progressCount)
    .replace('{done}', String(done)).replace('{total}', String(total));

  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // the newest rating per stroke wins: a swimmer can be rated more than once
  function latestByStroke(ratings) {
    const out = {};
    for (const r of ratings || []) {
      const key = String(r.skill || '').toLowerCase();
      if (!STROKES.includes(key)) continue;
      const seen = out[key];
      if (!seen || String(r.assessed_on) > String(seen.assessed_on)) out[key] = r;
    }
    return out;
  }

  function analyze(data) {
    const swimmer = data.swimmer || {};
    const latest = latestByStroke(data.ratings || data.skills || []);
    const steps = STROKES.map((s) => {
      const r = latest[s] || null;
      const stars = r ? Number(r.stars) : 0;
      return {
        stroke: s,
        stars: Number.isFinite(stars) ? stars : 0,
        rated: !!r,
        done: !!r && stars >= PASS,
        assessedOn: r ? String(r.assessed_on) : null,
      };
    });
    const doneCount = steps.filter((s) => s.done).length;
    const missing = steps.filter((s) => !s.done);
    return {
      swimmer,
      level: swimmer.level || null,
      steps,
      doneCount,
      total: STROKES.length,
      complete: doneCount === STROKES.length,
      missing,
      rated: steps.filter((s) => s.rated).length,
    };
  }

  const strokeName = (code, label) => label['stroke' + code[0].toUpperCase() + code.slice(1)] || code;

  const stars = (n) => {
    let out = '';
    for (let i = 1; i <= 5; i += 1) out += `<span class="q-star ${i <= n ? 'on' : ''}">★</span>`;
    return out;
  };

  function render(data, ctx = {}) {
    const label = words();
    const a = ctx.analysis || analyze(data);
    const s = a.swimmer;
    if (ctx.cert) return certificate(a, label);

    const steps = a.steps.map((st) => `<div class="card card-pad q-step ${st.done ? 'q-done' : ''}">
        <div class="between wrap">
          <div>
            <div class="q-step-name">${esc(strokeName(st.stroke, label))}</div>
            <div class="q-stars">${stars(st.stars)}</div>
            <div class="muted small">${st.rated
    ? `${esc(label.assessedOn)}: ${esc(st.assessedOn)}`
    : esc(label.notRated)}</div>
          </div>
          <div>${st.done
    ? `<span class="q-chip q-chip-done">${esc(label.done)}</span>`
    : `<span class="q-chip q-chip-missing">${esc(label.missing)}</span>`}</div>
        </div>
      </div>`).join('');

    const pct = Math.round((a.doneCount / a.total) * 100);
    return `<style>
      .q { display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr); }
      .q > * { min-width: 0; }
      .q .between { min-width: 0; }
      .q .section-title { display: block; min-width: 0; width: 100%; }
      .q .section-title h1 { white-space: normal; overflow-wrap: anywhere; }
      .q .section-title .muted { display: block; white-space: normal; overflow-wrap: anywhere; }
      .q-steps { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
      .q-step-name { font-weight: 700; font-size: 15px; }
      .q-stars { font-size: 18px; letter-spacing: 2px; color: rgba(159,182,201,.35); }
      .q-star.on { color: #ffb020; }
      .q-chip { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 11px; }
      .q-chip-done { background: rgba(53,227,155,.14); color: #35e39b; }
      .q-chip-missing { background: rgba(255,176,32,.16); color: #ffb020; }
      .q-done { border-color: rgba(53,227,155,.35); }
      .q-bar { height: 10px; border-radius: 999px; background: rgba(159,182,201,.18); overflow: hidden; }
      .q-bar i { display: block; height: 100%; background: var(--accent, #38e0ff); }
      .q-miss { display: flex; gap: 6px; flex-wrap: wrap; }
      @media print {
        body * { visibility: hidden; }
        .q-cert, .q-cert * { visibility: visible; }
        .q-cert { position: absolute; inset: 0; margin: 0; border: 0; box-shadow: none; }
        .q-no-print { display: none !important; }
      }
    </style>
    <div class="q">
      <div class="between wrap">
        <div class="section-title">
          <h1>${esc(label.title)}</h1>
          <span class="muted">${esc(s.full_name || '')} · ${esc(a.level || label.noLevel)}</span>
        </div>
        <div class="row wrap">
          <a class="btn btn-ghost" href="#/passport/${esc(s.id || '')}">${esc(label.passport)}</a>
        </div>
      </div>

      <div class="card card-pad">
        <div class="between wrap" style="margin-bottom:8px">
          <h3>${esc(label.progress)} · ${esc(a.level || label.noLevel)}</h3>
          <span class="muted">${esc(count(a.doneCount, a.total, label))}</span>
        </div>
        <div class="q-bar"><i style="width:${pct}%"></i></div>
        <p class="muted small" style="margin-top:8px">${esc(label.subtitle)}</p>
        ${a.complete ? `<div class="row wrap" style="margin-top:10px">
          <a class="btn" href="#/quest/${esc(s.id || '')}?cert=1">${esc(label.certificate)}</a></div>` : ''}
      </div>

      <div class="q-steps">${steps}</div>

      <div class="card card-pad">
        <h3>${esc(a.complete ? label.allDone : label.next)}</h3>
        ${a.missing.length
    ? `<div class="q-miss">${a.missing.map((m) => `<span class="q-chip q-chip-missing">${esc(strokeName(m.stroke, label))} · ${m.rated ? `${m.stars}/5` : esc(label.notRated)}</span>`).join('')}</div>`
    : `<p class="muted">${esc(label.nothingMissing)}</p>`}
      </div>
    </div>`;
  }

  function certificate(a, label) {
    const s = a.swimmer || {};
    const today = (() => {
      const d = new Date();
      return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    })();
    const body = a.complete ? `
      <div class="q-cert card card-pad">
        <div style="text-align:center;padding:28px 18px">
          <div class="muted" style="letter-spacing:.18em;font-size:12px">AQUANEX · SWIM EGYPT</div>
          <h1 style="margin:14px 0 6px">${esc(label.certTitle)}</h1>
          <div class="muted" style="margin-bottom:18px">${esc(label.certLine)}</div>
          <div style="font-size:30px;font-weight:800;margin:10px 0">${esc(s.full_name || '')}</div>
          <div style="font-size:20px;margin:6px 0 22px">${esc(a.level || '')}</div>
          <div class="row wrap" style="justify-content:center;gap:28px">
            <div><div class="muted small">${esc(label.certDate)}</div><div>${esc(today)}</div></div>
            <div><div class="muted small">${esc(label.certBy)}</div>
              <div style="border-bottom:1px solid rgba(159,182,201,.5);width:170px;height:22px"></div></div>
          </div>
        </div>
      </div>`
      : `<div class="card card-pad">
          <h3>${esc(label.certLocked)}</h3>
          <div class="q-miss" style="margin-top:10px">${a.missing.map((m) => `<span class="q-chip q-chip-missing">${esc(strokeName(m.stroke, label))} · ${m.rated ? `${m.stars}/5` : esc(label.notRated)}</span>`).join('')}</div>
        </div>`;

    return `<div class="q">
      <div class="between wrap q-no-print">
        <div class="section-title"><h1>${esc(label.certificate)}</h1></div>
        <div class="row wrap">
          <a class="btn btn-ghost" href="#/quest/${esc(s.id || '')}">${esc(label.back)}</a>
          <button class="btn" id="q-print" ${a.complete ? '' : 'disabled'}>${esc(label.print)}</button>
        </div>
      </div>
      ${body}
    </div>`;
  }

  function mount(view, data, ctx = {}) {
    const btn = view.querySelector('#q-print');
    if (btn) btn.addEventListener('click', () => window.print());
  }

  return { render, mount, analyze, latestByStroke, PASS, _strokes: STROKES };
})();

if (typeof window !== 'undefined') window.Quest = Quest;
if (typeof module !== 'undefined' && module.exports) module.exports = Quest;

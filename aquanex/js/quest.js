// AQUANEX — SwimQuest: one swimmer's path, the level they are on, and the
// certificate for the level the club actually passed them on.
//
// Where the truth comes from: the club's own evaluation (assessments +
// assessment_scores, through the assessment_payload function). A level is
// completed when the evaluator's decision was «up» — the same meaning the
// promotion has everywhere else. Nothing here invents a passing bar out of
// star counts.
const Quest = (() => {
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
    title: t('title', 'مسار التعلّم'),
    kicker: t('kicker', 'SwimQuest'),
    subtitle: t('subtitle', 'مستواه الحالي ومهاراته، والقرار اللي النادي خده في آخر تقييم'),
    level: t('level', 'المستوى'),
    noLevel: t('noLevel', 'من غير مستوى'),
    skills: t('skills', 'مهارات المستوى'),
    notRated: t('notRated', 'لسه ما اتقيمتش'),
    lastAssessment: t('lastAssessment', 'آخر تقييم'),
    neverAssessed: t('neverAssessed', 'السبّاح ده لسه ما اتقيمش — المسار بيبدأ من أول تقييم شهري'),
    decisionUp: t('decisionUp', 'اترقّى'), decisionStay: t('decisionStay', 'فضل زي ما هو'),
    decisionDown: t('decisionDown', 'اتنزّل مستوى'),
    progress: t('progress', 'المستوى'),
    done: t('done', 'خلصت'), missing: t('missing', 'ناقص'),
    next: t('next', 'اللي ناقص دلوقتي'),
    oneStarLeft: t('oneStarLeft', 'فاضل نجمة'),
    starsLeft: t('starsLeft', 'فاضل {n} نجوم'),
    full: t('full', 'تمام'),
    certReady: t('certReady', 'الشهادة جاهزة'),
    certLocked: t('certLocked', 'الشهادة بتفتح لما التقييم يقرر الترقية'),
    certificate: t('certificate', 'الشهادة'),
    print: t('print', 'طباعة / حفظ PDF'),
    back: t('back', 'رجوع للمسار'),
    passport: t('passport', 'الجواز'),
    pickSwimmer: t('pickSwimmer', 'اختار سبّاح تشوف مساره'),
    search: t('search', 'دوّر على اسم'),
    noSwimmers: t('noSwimmers', 'مفيش سبّاحين'),
    certTitle: t('certTitle', 'شهادة إتمام مستوى'),
    certLine: t('certLine', 'أتم بنجاح متطلبات'),
    certBy: t('certBy', 'المدرب المسؤول'),
    certDate: t('certDate', 'تاريخ التقييم'),
    certNo: t('certNo', 'رقم الشهادة'),
    certVerify: t('certVerify', 'للتحقق من الشهادة'),
    academy: t('academy', 'الأكاديمية'),
    branch: t('branch', 'الفرع'),
    levelOf: t('levelOf', 'المستوى'),
    assessments: t('assessments', 'التقييمات'),
    pastCerts: t('pastCerts', 'شهادات سابقة'),
    pastCertsNote: t('pastCertsNote', 'كل شهادة لمستوى عدّاه — مش للمستوى اللي عليه دلوقتي'),
    forLevelPassed: t('forLevelPassed', 'شهادة المستوى اللي عدّاه'),
    countOf: t('countOf', '{done} من {total}'),
  });

  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  // «10 ديسمبر 2026» — a date a person reads, not an ISO string
  function longDate(iso, arabic) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    const months = arabic ? AR_MONTHS : EN_MONTHS;
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  }

  const isArabic = () => {
    try {
      if (typeof I18n !== 'undefined' && I18n && typeof I18n.locale === 'function') return I18n.locale() !== 'en';
    } catch (e) { /* fall through */ }
    return true;
  };

  function analyze(data) {
    const swimmer = data.swimmer || {};
    const payload = data.payload || {};
    const levels = payload.levels || [];
    const history = (payload.history || []).slice();
    const currentName = payload.current || swimmer.level || null;
    const level = levels.find((l) => l.name === currentName) || null;
    const skills = (level && level.skills) || [];

    // the newest assessment recorded against the level the swimmer is on now
    const latestHere = history.find((a) => a.level === currentName) || null;
    const scoreOf = (name) => {
      const s = (latestHere && latestHere.scores || []).find((x) => x.skill === name);
      return s ? Number(s.score) : null;
    };
    const steps = skills.map((k) => {
      const score = scoreOf(k.name);
      return { name: k.name, score, rated: score !== null };
    });

    // the level the club last passed them on: the newest «up» decision
    // a promotion moves the swimmer up, so the level the club passed them on is
    // the level of that evaluation. The certificate is offered only when that
    // evaluation is for the level they are on now — otherwise the screen would
    // be handing out a certificate for a level nobody assessed.
    const passed = history.find((a) => a.decision === 'up' && a.level === currentName) || null;

    return {
      swimmer, level: level, levelName: currentName, levels, history,
      steps, latestHere, passed,
      assessedCount: history.length,
      certificateReady: !!passed,
    };
  }

  const stars = (n) => {
    let out = '';
    for (let i = 1; i <= 5; i += 1) out += `<span class="q-star ${n !== null && i <= n ? 'on' : ''}">★</span>`;
    return out;
  };

  const scoreWords = (score, label) => {
    if (score === null) return label.notRated;
    if (score >= 5) return label.full;
    const left = 5 - score;
    return left === 1 ? label.oneStarLeft : String(label.starsLeft).replace('{n}', String(left));
  };

  function render(data, ctx = {}) {
    const label = words();
    if (!data.swimmer) return picker(data, label);
    const a = ctx.analysis || analyze(data);
    if (ctx.cert) return certificate(Object.assign({}, a, { cert: data.cert || null }), label);
    const s = a.swimmer;

    const rows = a.steps.length ? a.steps.map((st) => `<div class="q-row ${st.rated ? '' : 'q-row-empty'}">
        <div class="q-row-main">
          <div class="q-row-name">${esc(st.name)}</div>
          <div class="q-row-state">${esc(scoreWords(st.score, label))}</div>
        </div>
        ${st.rated ? `<div class="q-row-stars">${stars(st.score)}</div>` : '<div class="q-row-stars q-row-nostars"></div>'}
      </div>`).join('')
      : `<p class="muted">${esc(label.noLevel)}</p>`;

    const missing = a.steps.filter((x) => !x.rated || x.score < 5);
    const past = (a.history || []).filter((x) => x.decision === 'up');
    const decided = a.latestHere ? a.latestHere.decision : null;
    const decidedText = decided === 'up' ? label.decisionUp : (decided === 'down' ? label.decisionDown : (decided === 'stay' ? label.decisionStay : ''));

    return `<style>
      .q { display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr); }
      .q > * { min-width: 0; }
      .q .between { min-width: 0; }
      .q-head { display: block; min-width: 0; }
      .q-head h1 { font-size: 30px; font-weight: 800; line-height: 1.15; margin: 0 0 4px; white-space: normal; overflow-wrap: anywhere; }
      .q-head .q-kicker { color: var(--muted, #9fb6c9); font-size: 13px; }
      .q-level { font-size: 20px; font-weight: 700; margin-top: 10px; }
      .q-rows { display: grid; gap: 8px; }
      .q-row { display: flex; align-items: center; justify-content: space-between; gap: 10px;
        min-height: 64px; padding: 10px 12px; border: 1px solid rgba(159,182,201,.18); border-radius: 10px; }
      .q-row-empty { border-style: dashed; }
      .q-row-name { font-weight: 700; font-size: 15px; }
      .q-row-state { color: var(--muted, #9fb6c9); font-size: 12px; margin-top: 2px; }
      .q-row-stars { font-size: 18px; letter-spacing: 2px; color: rgba(159,182,201,.35); white-space: nowrap; }
      .q-star.on { color: #ffb020; }
      .q-bar { height: 10px; border-radius: 999px; background: rgba(159,182,201,.18); overflow: hidden; }
      .q-bar i { display: block; height: 100%; background: #0789A8; }
      .q-chip { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 11px; }
      .q-chip-up { background: rgba(7,137,168,.18); color: #38d6f0; }
      .q-chip-warn { background: rgba(255,176,32,.16); color: #ffb020; }
      .q-miss { display: flex; gap: 6px; flex-wrap: wrap; }
      @media print {
        @page { size: A4 landscape; margin: 10mm; }
        body { background: #fff !important; }
        body * { visibility: hidden; }
        .q-cert, .q-cert * { visibility: visible; }
        .q-cert { position: absolute; inset: 0; margin: 0; }
        .q-no-print { display: none !important; }
      }
    </style>
    <div class="q">
      <div class="between wrap">
        <div class="q-head">
          <h1>${esc(label.title)}</h1>
          <div class="q-kicker">${esc(label.kicker)} · ${esc(s.full_name || '')}</div>
          <div class="q-level">${esc(a.levelName || label.noLevel)}</div>
        </div>
        <div class="row wrap">
          <a class="btn btn-ghost" href="#/passport/${esc(s.id || '')}">${esc(label.passport)}</a>
        </div>
      </div>

      <div class="card card-pad">
        <div class="between wrap" style="margin-bottom:8px">
          <h3>${esc(label.lastAssessment)}</h3>
          <span class="muted">${a.latestHere
    ? `${esc(longDate(a.latestHere.at, isArabic()))} · ${esc(a.latestHere.by || '')}`
    : esc(label.neverAssessed)}</span>
        </div>
        ${a.latestHere ? `<div class="q-bar"><i style="width:${Math.round((a.steps.filter((x) => x.rated).length / Math.max(1, a.steps.length)) * 100)}%"></i></div>` : ''}
        <div class="row wrap" style="margin-top:10px;gap:8px">
          ${decidedText ? `<span class="q-chip ${decided === 'up' ? 'q-chip-up' : 'q-chip-warn'}">${esc(decidedText)}</span>` : ''}
          ${a.certificateReady ? `<a class="btn" href="#/quest/${esc(s.id || '')}?cert=1">${esc(label.certificate)}</a>` : `<span class="q-chip q-chip-warn">${esc(label.certLocked)}</span>`}
        </div>
      </div>

      ${past.length ? `<div class="card card-pad">
        <h3>${esc(label.pastCerts)}</h3>
        <p class="muted small" style="margin:4px 0 10px">${esc(label.pastCertsNote)}</p>
        <div class="q-rows">${past.map((a2) => `<a class="q-row q-row-link" href="#/quest/${esc(s.id || '')}?cert=1&a=${esc(a2.id)}">
          <div class="q-row-main">
            <div class="q-row-name">${esc(a2.level || '')}</div>
            <div class="q-row-state">${esc(longDate(a2.at, isArabic()))}</div>
          </div>
          <span class="q-chip q-chip-up">${esc(label.certificate)}</span>
        </a>`).join('')}</div>
      </div>` : ''}

      ${missing.length ? `<div class="card card-pad">
        <h3>${esc(label.next)}</h3>
        <div class="q-miss">${missing.map((m) => `<span class="q-chip q-chip-warn">${esc(m.name)}: ${esc(scoreWords(m.score, label))}</span>`).join('')}</div>
      </div>` : ''}

      <div class="card card-pad">
        <h3>${esc(label.skills)}</h3>
        <div class="q-rows">${rows}</div>
      </div>
    </div>`;
  }

  function picker(data, label) {
    const swimmers = (data.swimmers || []).filter((s) => s.is_active !== false);
    const rows = swimmers.slice()
      .sort((a, b) => String(a.full_name).localeCompare(String(b.full_name)))
      .map((s) => `<a class="q-row q-row-link" href="#/quest/${esc(s.id)}">
        <div class="q-row-main">
          <div class="q-row-name">${esc(s.full_name)}</div>
          <div class="q-row-state">${esc(s.level || label.noLevel)}</div>
        </div>
      </a>`).join('');
    return `<style>
      .q { display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr); }
      .q > * { min-width: 0; }
      .q-head h1 { font-size: 30px; font-weight: 800; margin: 0 0 4px; }
      .q-rows { display: grid; gap: 8px; }
      .q-row { display: flex; align-items: center; justify-content: space-between; gap: 10px;
        min-height: 64px; padding: 10px 12px; border: 1px solid rgba(159,182,201,.18); border-radius: 10px; text-decoration: none; color: inherit; }
      .q-row-name { font-weight: 700; font-size: 15px; }
      .q-row-state { color: var(--muted, #9fb6c9); font-size: 12px; }
    </style>
    <div class="q">
      <div class="q-head">
        <h1>${esc(label.title)}</h1>
        <div class="muted">${esc(label.kicker)} · ${esc(label.pickSwimmer)}</div>
      </div>
      <div class="card card-pad">
        <input class="input" id="q-search" placeholder="${esc(label.search)}" style="margin-bottom:10px">
        <div class="q-rows" id="q-list">${rows || `<p class="muted">${esc(label.noSwimmers)}</p>`}</div>
      </div>
    </div>`;
  }

  // the certificate: a document, not a dark block — white page, navy ink, teal frame
  function certificate(a, label) {
    const s = a.swimmer || {};
    const passed = a.cert || a.passed;
    if (!passed) {
      return `<div class="q">
        <div class="between wrap q-no-print">
          <div class="q-head"><h1>${esc(label.certificate)}</h1></div>
          <div class="row wrap"><a class="btn btn-ghost" href="#/quest/${esc(s.id || '')}">${esc(label.back)}</a></div>
        </div>
        <div class="card card-pad">
          <h3>${esc(label.certLocked)}</h3>
          <p class="muted small">${esc(label.neverAssessed)}</p>
        </div>
      </div>`;
    }
    const org = a.org || {};
    const certNo = passed.certificate_no || ('AQX-' + String(passed.id || '').replace(/-/g, '').slice(0, 8).toUpperCase());
    const verify = `verify.html?no=${encodeURIComponent(certNo)}`;
    return `<div class="q">
      <div class="between wrap q-no-print">
        <div class="q-head"><h1>${esc(label.certificate)}</h1></div>
        <div class="row wrap">
          <a class="btn btn-ghost" href="#/quest/${esc(s.id || '')}">${esc(label.back)}</a>
          <button class="btn" id="q-print">${esc(label.print)}</button>
        </div>
      </div>
      <style>
        .q-cert { background: #ffffff; color: #10243a; border: 3px solid #0789A8; border-radius: 6px;
          padding: 26px 30px; box-shadow: 0 6px 24px rgba(0,0,0,.18); }
        .q-cert-inner { display: grid; grid-template-rows: auto 1fr auto; gap: 18px; min-height: 420px; }
        .q-cert-brand { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
        .q-cert-logo { font-weight: 900; letter-spacing: .12em; color: #0789A8; font-size: 18px; }
        .q-cert-org { color: #4a6076; font-size: 13px; }
        .q-cert-body { text-align: center; align-self: center; }
        .q-cert-title { font-size: 26px; font-weight: 800; color: #10243a; }
        .q-cert-line { color: #4a6076; font-size: 13px; margin: 6px 0 4px; }
        .q-cert-note { color: #0789A8; font-size: 12px; margin-bottom: 16px; }
        .q-cert-name { font-size: 34px; font-weight: 900; color: #0789A8; margin: 6px 0; }
        .q-cert-level { font-size: 18px; color: #10243a; }
        .q-cert-foot { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; border-top: 1px solid #d7e3ea; padding-top: 12px; }
        .q-cert-lab { color: #6b7f92; font-size: 11px; }
        .q-cert-val { font-size: 14px; font-weight: 700; color: #10243a; }
        @media print {
          .q-cert { box-shadow: none; border-radius: 0; padding: 0; border-width: 4px; }
          .q-cert-inner { min-height: 170mm; }
          .q-cert-name { font-size: 40px; }
        }
      </style>
      <div class="q-cert">
        <div class="q-cert-inner">
          <div class="q-cert-brand">
            <div class="q-cert-logo">AQUANEX</div>
            <div class="q-cert-org">${esc(org.name || 'AQUANEX Club')}${org.branch ? ` · ${esc(org.branch)}` : ''}</div>
          </div>
          <div class="q-cert-body">
            <div class="q-cert-title">${esc(label.certTitle)}</div>
            <div class="q-cert-line">${esc(label.certLine)}</div>
            <div class="q-cert-note">${esc(label.forLevelPassed)}</div>
            <div class="q-cert-name">${esc(passed.swimmer_name || s.full_name || '')}</div>
            <div class="q-cert-level">${esc(passed.level_name || passed.level || '')}</div>
          </div>
          <div class="q-cert-foot">
            <div>
              <div class="q-cert-lab">${esc(label.certDate)}</div>
              <div class="q-cert-val">${esc(longDate(passed.assessed_at || passed.at, isArabic()))}</div>
            </div>
            <div>
              <div class="q-cert-lab">${esc(label.certBy)}</div>
              <div class="q-cert-val">${esc(passed.assessor || passed.by || '')}</div>
            </div>
            <div>
              <div class="q-cert-lab">${esc(label.certNo)}</div>
              <div class="q-cert-val">${esc(certNo)}</div>
            </div>
            <div>
              <div class="q-cert-lab">${esc(label.certVerify)}</div>
              <div class="q-cert-val">${esc(verify)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }

  function mount(view, data, ctx = {}) {
    const btn = view.querySelector('#q-print');
    if (btn) btn.addEventListener('click', () => window.print());
    const search = view.querySelector('#q-search');
    if (search) search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      for (const a of view.querySelectorAll('.q-row-link')) {
        const name = a.innerText.toLowerCase();
        a.style.display = !q || name.includes(q) ? '' : 'none';
      }
    });
  }

  return { render, mount, analyze, longDate, _stars: stars };
})();

if (typeof window !== 'undefined') window.Quest = Quest;
if (typeof module !== 'undefined' && module.exports) module.exports = Quest;

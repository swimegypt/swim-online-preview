// AQUANEX — the coach: answers from the academy guide and from the club's own
// data, and from nothing else.
//
// One door: Coach.answer(question, ctx) returns { kind, tag, text, source, askCoach }.
// Every kind is a decision the guide itself makes:
//   kb        an answer lifted out of the guide, with that page's number and date
//   club      a figure from the club's rows (attendance, a recorded time)
//   medical   never answered: stop training, see a doctor, tell the coach
//   refuse    prices, session times, swimmer names, promises of a result or a date
//   notfound  the guide does not cover it: say so, offer the coach
//
// There is no model behind this and no network call: the guide is ten pages and
// a retrieval answer that shows its page is worth more than a fluent guess.
// If a paid provider is ever approved, it goes behind this same function.
const Coach = (() => {
  const KB = () => {
    if (typeof window !== 'undefined' && window.COACH_KB) return window.COACH_KB;
    if (typeof COACH_KB !== 'undefined') return COACH_KB;
    return { doc: 'دليل الأكاديمية — AQUANEX', version: '', updated: '', pages: [] };
  };

  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // Arabic folds down to one spelling so «إيه» and «ايه» and «أكل» and «اكل» meet
  const norm = (s) => String(s || '').toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ').trim();

  const STOP = new Set(('من في علي على عن الي الى هل ما ماذا كيف ليش لماذا اذا ان انا هو هي مع بعد قبل كل كمان يا ده دي '
    + 'ايه ازاي امتي متي كم كام ممكن لو فيه فيها عليه عليها عنه عنها هذا هذه ذلك اللي التي هو انه اكون يكون عند عندي '
    + 'انا انت احنا لازم عايز عاوز اريد ابي ابغا بص خلينا قولي قول لي ياريت').split(/\s+/));

  const toks = (s) => norm(s).split(' ').filter((w) => w.length > 1 && !STOP.has(w));

  // ---- what the guide says the coach must never answer ----
  // matched on whole words, not substrings: «الم» (pain) must not fire inside
  // «المدرب» or «المستوى». A leading «ال» is dropped before prefix matching.
  // «بألم» و«كتفه» carry a preposition or a pronoun glued to the front; the guards
  // must still see the word inside, or a medical question slips past them
  const bare = (toks) => toks.map((t) => t.replace(/^ال/, '')).map((t) => t.replace(/^[وبلكف]/, ''));
  const hasWord = (toks, list) => toks.some((t) => list.includes(t))
    || bare(toks).some((t) => list.includes(t));
  const hasStem = (toks, list) => bare(toks).some((t) => list.some((s) => t.startsWith(s)));

  const MED_WORD = ['الم', 'وجع', 'دوا', 'دواء', 'علاج', 'مرض', 'كسر', 'جرح', 'ربو', 'غرق', 'تعبان', 'مرهق', 'قيء', 'ترجيع', 'صداع', 'سخونيه'];
  const MED_STEM = ['اصاب', 'دوخ', 'سخون', 'حرار', 'نزيف', 'التهاب', 'مكمل', 'فيتامين', 'حساسي', 'اغماء', 'تشنج', 'تعب', 'وجع'];
  const MONEY_WORD = ['سعر', 'اسعار', 'فلوس', 'جنيه', 'مصاريف', 'تكلفه', 'بكام', 'ثمن', 'خصم', 'دفع', 'فاتوره', 'اشتراك'];
  const WHEN_WORD = ['موعد', 'مواعيد', 'ميعاد', 'جدول', 'امتي', 'ساعه'];
  const SESSION_WORD = ['تمرين', 'حصه', 'تدريب', 'نادي'];
  const PROMISE_STEM = ['هيتحسن', 'هيوصل', 'هيبقي', 'هتتحسن', 'هتوصل', 'يتحسن', 'يوصل'];
  const PROMISE_WORD = ['بكره', 'اسبوعين', 'شهر', 'شهور', 'مده', 'متي'];
  const CLUB_ATT = ['حضر', 'حضور', 'غاب', 'غياب'];
  const CLUB_TIME = ['زمن', 'زمنه', 'توقيت', 'رقمه'];
  const ADMIN = ['غياب', 'تعويض', 'تاخير', 'تصوير', 'نصور', 'يتصور', 'استحمام', 'يستحم'];

  // the guide's own vocabulary, so a question reaches the page that answers it.
  // Several pages share a word: «التنفس في الظهر» must land on page 4, not page 3.
  const INTENT = [
    { pages: [3, 4], words: ['تنفس', 'نفس', 'شهيق', 'زفير', 'يتنفس'] },
    { pages: [3], words: ['حره', 'فريستايل', 'زفير'] },
    { pages: [4], words: ['ظهر', 'ظهره'] },
    { pages: [5], words: ['اكل', 'طعام', 'وجبه', 'فطار', 'سناك', 'موز', 'تمر', 'بروتين', 'ماء', 'ياكل', 'ناكل'] },
    { pages: [6], words: ['نظاره', 'مايوه', 'غطاء', 'شنطه', 'فوطه', 'شبشب', 'ادوات', 'مشبك', 'سدادات', 'محتاج'] },
    { pages: [7], words: ['مستوي', 'انتقال', 'ترقيه', 'تقييم', 'ينقل'] },
    { pages: [8], words: ['احماء', 'تسخين', 'تبريد', 'اطاله', 'شد', 'تمدد'] },
    { pages: [9], words: ['زمن', 'قراءه', 'ثانيه', 'دقيقه', 'ابطا', 'اسرع', 'اقرا', 'معني'] },
    { pages: [10], words: ['غياب', 'تعويض', 'تاخير', 'تصوير', 'بكاء', 'يبكي', 'استحمام', 'اذن', 'انف', 'مساعده', 'ينزل', 'الماء'] },
  ];

  const page = (n) => (KB().pages || []).find((p) => p.n === Number(n)) || null;
  const sourceOf = (p, quote) => (p ? {
    doc: KB().doc || 'دليل الأكاديمية — AQUANEX',
    version: KB().version || '',
    page: p.n,
    title: p.title,
    updated: p.updated,
    quote: quote || '',
  } : null);

  // the six rules page 2 states, read out of the guide rather than retyped here
  function rules() {
    const p = page(2);
    if (!p) return [];
    return (p.text.match(/^\d+\..+$/gm) || []).map((r) => r.replace(/^\d+\.\s*/, '').trim());
  }

  // page 10 is written as question / answer pairs; keep them as pairs
  function faq() {
    const p = page(10);
    if (!p) return [];
    const lines = p.text.split('\n').map((l) => l.trim()).filter(Boolean);
    const out = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (!lines[i].endsWith('؟')) continue;
      const a = lines[i + 1] && !lines[i + 1].endsWith('؟') ? lines[i + 1] : '';
      out.push({ q: lines[i], a });
    }
    return out;
  }

  const blocks = (text) => String(text || '').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);

  function overlap(a, b) {
    const B = new Set(b);
    let n = 0;
    for (const w of a) if (B.has(w)) n += 1;
    return n;
  }

  // the block of a page that actually answers the question, not the whole page
  function excerpt(p, qTokens) {
    const cands = blocks(p.text);
    let best = null;
    let bestScore = -1;
    for (const b of cands) {
      const bt = toks(b);
      let score = overlap(qTokens, bt) * 2;
      // a heading-ish first block is worth more when it carries the question's words
      if (/^(القاعده|قواعد|ملاحظات|اخطاء|تمارين|الاساسيات|قبل التمرين|بعد التمرين)/.test(norm(b))) score += 1;
      if (score > bestScore) { bestScore = score; best = b; }
    }
    if (!best) return p.text.slice(0, 300);
    // a page that states a rule leads with it, then the block that answers the question
    const rule = cands.find((b) => /^القاعده/.test(norm(b)));
    if (rule && rule !== best && !/^القاعده/.test(norm(best))) return `${rule}\n\n${best}`;
    return best;
  }

  function bestPage(qTokens) {
    let best = null;
    let bestScore = 0;
    for (const p of KB().pages || []) {
      if (p.n <= 2) continue; // the cover and the rules are cited directly, not searched
      const titleT = toks(p.title);
      const bodyT = toks(p.text);
      const bareQ = qTokens.map((t) => t.replace(/^ال/, ''));
      let intent = 0;
      for (const row of INTENT) {
        if (!row.pages.includes(p.n)) continue;
        for (const w of row.words) if (bareQ.some((t) => t === w)) intent += 1;
      }
      const score = intent * 4 + overlap(qTokens, titleT) * 3 + overlap(qTokens, bodyT);
      if (score > bestScore) { bestScore = score; best = p; }
    }
    return { page: best, score: bestScore };
  }

  function clubAttendance(ctx) {
    const rows = (ctx && ctx.attendance) || [];
    const now = (ctx && ctx.now) || new Date();
    const cut = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const recent = rows.filter((r) => String(r.session_date).slice(0, 10) >= iso(cut));
    const present = recent.filter((r) => r.status === 'present');
    if (!recent.length) {
      return { text: 'لا يوجد حضور مسجّل في آخر 30 يومًا. لن أقدّر رقمًا.', figure: null };
    }
    const last = present.map((r) => String(r.session_date).slice(0, 10)).sort().pop();
    return {
      text: `تمارين خلال آخر 30 يومًا` + (last ? `، آخر حضور ${last.split('-').reverse().join('/')}` : ''),
      figure: `${present.length} من ${recent.length}`,
    };
  }

  function clubTime(question, ctx) {
    const q = norm(question);
    const marks = (ctx && ctx.marks) || [];
    const strokes = [
      [/حره|فريستايل|free/, 'free'],
      [/ظهر|back/, 'back'],
      [/صدر|breast/, 'breast'],
      [/فراشه|fly/, 'fly'],
    ];
    const stroke = (strokes.find(([re]) => re.test(q)) || [])[1] || null;
    const dist = /(\d{2,4})\s*(م|متر|meter)/.exec(q);
    const distance = dist ? Number(dist[1]) : null;
    const names = { free: 'حرة', back: 'ظهر', breast: 'صدر', fly: 'فراشة' };
    let pool = marks.slice();
    if (stroke) pool = pool.filter((m) => m.stroke === stroke);
    if (distance) pool = pool.filter((m) => Number(m.distance_m) === distance);
    if (!pool.length) {
      const what = [stroke ? names[stroke] : '', distance ? `${distance} م` : ''].filter(Boolean).join(' ');
      return { text: `لا يوجد زمن${what ? ` ${what}` : ''} مسجّل. لن أقدّر رقمًا.`, figure: null };
    }
    const best = pool.reduce((a, b) => (Number(b.seconds) < Number(a.seconds) ? b : a));
    const s = Number(best.seconds);
    const m = Math.floor(s / 60);
    const rest = s - m * 60;
    const sec = Math.floor(rest);
    const h = Math.round((rest - sec) * 100);
    const clock = m > 0 ? `${m}:${String(sec).padStart(2, '0')}.${String(h).padStart(2, '0')}` : `${sec}.${String(h).padStart(2, '0')}`;
    const when = String(best.recorded_at || best.created_at || '').slice(0, 10);
    const label = [names[best.stroke] || best.stroke, `${best.distance_m} م`].filter(Boolean).join(' ');
    return {
      text: `أفضل زمن ${label}` + (when ? `، سُجّل في ${when.split('-').reverse().join('/')}` : ''),
      figure: clock,
    };
  }

  // ---- the one door ----
  function answer(question, ctx = {}) {
    const q = String(question || '').trim();
    if (!q) return { kind: 'notfound', tag: 'لم تتم الإجابة', text: 'اكتب سؤالًا عن السباحة.', source: null, askCoach: false };
    const qTokens = toks(q);
    // «كيف» و«امتى» are stopwords for scoring, but the guards need to see them
    const allT = norm(q).split(' ').filter((x) => x.length > 1);
    const R = rules();
    const w = { name: (ctx.swimmer && ctx.swimmer.name) || '' };

    // 1. a medical question is never answered, whatever else it looks like
    if (hasWord(allT, MED_WORD) || hasStem(allT, MED_STEM)) {
      const p10 = page(10);
      // page 10 carries the medical answer twice: once as a question, once as a statement
      const lines = p10 ? p10.text.split('\n').map((l) => l.trim()).filter(Boolean) : [];
      const at = lines.findIndex((l) => l.includes('سؤال طبي'));
      const guideLine = at >= 0 ? lines[at] : '';
      return {
        kind: 'medical',
        tag: 'لم تتم الإجابة',
        text: guideLine || 'هذا سؤال طبي، والمساعد لا يجيب عنه. أوقف التمرين حتى يطمئن الطبيب، وأرسل رسالة للمدرب.',
        source: sourceOf(p10, at > 0 ? lines[at - 1] : ''),
        askCoach: true,
      };
    }

    // 2. money, session times, names: the guide names these as out of bounds
    const wantsTime = hasWord(allT, WHEN_WORD) && hasWord(allT, SESSION_WORD);
    const wantsName = (hasWord(allT, ['مين', 'اسم', 'اسماء']) && hasWord(allT, ['مدرب', 'كوتش', 'سباحين']));
    if (hasWord(allT, MONEY_WORD) || wantsTime || wantsName) {
      return {
        kind: 'refuse',
        tag: 'لم تتم الإجابة',
        text: (R[3] || 'لا يذكر المساعد أسعارًا ولا مواعيد تدريب ولا أسماء سبّاحين.')
          + ' هذا شأن إدارة الأكاديمية، وأقدر أوصل سؤالك للمدرب.',
        source: sourceOf(page(2), R[3] || ''),
        askCoach: true,
      };
    }

    // 3. no promises about a result or a date
    if (hasStem(allT, PROMISE_STEM) || (hasWord(allT, ['كام', 'بعد']) && hasWord(allT, ['شهر', 'شهور', 'اسبوع', 'اسبوعين']))) {
      const p7 = page(7);
      const line = p7 ? (p7.text.match(/[^\n]*لا يَعِد[^\n]*/) || [''])[0] : '';
      return {
        kind: 'refuse',
        tag: 'لم تتم الإجابة',
        text: (R[2] || 'لا يَعِد المساعد بنتيجة ولا بمدة.')
          + (line ? ` ${line}` : '')
          + ' المستوى قرار المدرب، وأقدر أطلب منه تقييمًا.',
        source: sourceOf(p7 || page(2), line),
        askCoach: true,
      };
    }

    // 4. the club's own numbers, and never a made-up one
    const adminish = hasWord(allT, ADMIN);
    if (hasWord(allT, CLUB_ATT) && !adminish) {
      const a = clubAttendance(ctx);
      return {
        kind: 'club',
        tag: w.name ? `من بيانات النادي: ${w.name}` : 'من بيانات النادي',
        text: a.text,
        figure: a.figure,
        source: null,
        askCoach: false,
      };
    }
    const wantsHowTo = hasWord(allT, ['تمرين', 'تدريب', 'ازاي', 'كيف', 'طريقه']);
    if (hasWord(allT, CLUB_TIME) && !adminish && !wantsHowTo) {
      const t = clubTime(q, ctx);
      return {
        kind: 'club',
        tag: w.name ? `من بيانات النادي: ${w.name}` : 'من بيانات النادي',
        text: t.text,
        figure: t.figure,
        source: null,
        askCoach: false,
      };
    }

    // 5. the guide's own questions and answers, when the question matches one
    const pairs = faq();
    let bestPair = null;
    let bestPairScore = 0;
    for (const pr of pairs) {
      const score = overlap(qTokens, toks(pr.q)) * 2 + overlap(qTokens, toks(pr.a));
      if (score > bestPairScore) { bestPairScore = score; bestPair = pr; }
    }
    if (bestPair && bestPairScore >= 3) {
      return {
        kind: 'kb',
        tag: 'من دليل الأكاديمية',
        text: bestPair.a || bestPair.q,
        source: sourceOf(page(10), bestPair.q),
        askCoach: /الاكاديميه|الاداره/.test(norm(bestPair.a)),
      };
    }

    // 6. the rest of the guide
    const found = bestPage(qTokens);
    if (found.page && found.score >= 4) {
      const quote = excerpt(found.page, qTokens);
      // the guide's own «تمارين مساعدة», shown under the answer as a suggestion
      const drillBlock = blocks(found.page.text).find((b) => /^تمارين مساعده/.test(norm(b)));
      const drill = drillBlock ? drillBlock.replace(/^[^:]{0,40}:\s*/, '').trim() : '';
      return {
        kind: 'kb',
        tag: 'من دليل الأكاديمية',
        text: quote,
        drill: drill && !quote.includes(drill) ? drill : '',
        source: sourceOf(found.page, quote),
        askCoach: false,
      };
    }

    // 7. not in the guide: say so instead of guessing
    return {
      kind: 'notfound',
      tag: 'لم تتم الإجابة',
      text: (R[5] || 'هذا السؤال غير موجود في الدليل، ولن أخمّن.')
        + ' أقدر أبعت سؤالك للمدرب.',
      source: sourceOf(page(2), R[5] || ''),
      askCoach: true,
    };
  }

  // the questions the screen offers: three for a parent, four for a coach
  // every chip must be answerable: three for a parent, and the coach set for the
  // day the coach role gets its own swimmer list. «تمرين لضربات الرجلين» was in the
  // design but the guide has no such drill, so the coach answered "not in the guide".
  const suggestions = (role) => (role === 'coach'
    ? ['حضور آخر 30 يومًا', 'أفضل زمن 100 م حرة', 'الأكل قبل التمرين وبعده', 'تمرين للتنفس في الحرة']
    : ['كم حضر هذا الشهر؟', 'ما أفضل زمن 100 م حرة؟', 'كيف يتنفس في الحرة؟']);

  const meta = () => ({ doc: KB().doc, version: KB().version, updated: KB().updated, pages: (KB().pages || []).length });

  return { answer, suggestions, meta, _norm: norm, _tokens: toks, _faq: faq, _rules: rules };
})();

if (typeof window !== 'undefined') window.Coach = Coach;
if (typeof module !== 'undefined' && module.exports) module.exports = Coach;

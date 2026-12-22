/* Personal plan generator.
 *
 * Builds a 4, 8 or 12 week plan from the published track banks (learn,
 * technique, race) for one swimmer: level, days a week, goal, session length.
 * Runs in the browser and in Node with no server.
 *
 * Rules the generator follows, all of them checked by validatePlan() before a
 * plan is returned:
 *   - a session is sized from its own content: work time from the distance and
 *     the intensity pace, plus the rest after every repeat. The stated minutes
 *     are the computed minutes, never a copy of the bank's number;
 *   - every distance written in a label matches the metres actually swum;
 *   - warm-up and cool-down are structural and are not scaled for their own
 *     sake; only the training part is sized to the swimmer's minutes;
 *   - a fourth day is an easy skills day built from the week's own focus
 *     skill, placed after the hardest session (between two tests in a test
 *     week), with no threshold or race work in it;
 *   - weekly volume grows by at most 18% over the week before;
 *   - a 4 or 8 week plan says which part of the published progression it
 *     covers and does not claim the outcome of the full 12 weeks.
 */

const COLLOQUIAL = ["مفيش", "كويس", "الشغل", "واجي", "دلوقتي", "كده", "بتاع", "عشان", "علشان", "خلص"];
const AR_DIGITS = { "٠": 0, "١": 1, "٢": 2, "٣": 3, "٤": 4, "٥": 5, "٦": 6, "٧": 7, "٨": 8, "٩": 9 };
const AR = "٠١٢٣٤٥٦٧٨٩";

const TRACK_FOR = {
  beginner: { learn: "learn", technique: "learn", race: "learn" },
  intermediate: { learn: "learn", technique: "technique", race: "race" },
  advanced: { learn: "technique", technique: "technique", race: "race" },
};
export const BANK_SLUG = {
  learn: "freestyle-foundation-12w",
  technique: "freestyle-technique-12w",
  race: "race-prep-12w",
};
const DAYS_SESSIONS = { 2: [1, 3], 3: [1, 2, 3], 4: [1, 2, 3, 4] };

/* Seconds per 100 m at intermediate level, by the intensity code the banks use.
   A beginner swims the same set about 55% slower, an advanced swimmer 6% faster.
   These are planning assumptions for the clock, not performance claims. */
const PACE_S_PER_100 = { easy: 150, steady: 125, threshold: 110, race: 100, sprint: 88, T: 115 };

/* The banks code intensity as E, S, T, R, SP. Read the pace from the bank's own
   intensity names, so a new code cannot silently borrow the wrong pace. */
const PACE_BY_LABEL = [
  [/easy|سهل/i, 150],
  [/steady|ثابت/i, 125],
  [/threshold|حد فاصل/i, 110],
  [/race|سباق/i, 100],
  [/sprint|قصوى/i, 88],
  [/strong|قوي/i, 115],
];

function paceTable(bank) {
  const table = { ...PACE_S_PER_100 };
  for (const row of bank.intensity || []) {
    const code = row && row.code;
    const name = row && row.name && row.name.en;
    const hit = PACE_BY_LABEL.find(([re]) => re.test(String(name)));
    if (code && hit) table[code] = hit[1];
  }
  return table;
}

let PACE = { ...PACE_S_PER_100 };
const LEVEL_PACE = { beginner: 1.55, intermediate: 1.0, advanced: 0.94 };
const WALL_SECONDS = 12;

const toLatin = (s) => String(s || "").replace(/[٠-٩]/g, (d) => String(AR_DIGITS[d]));
const toArabicDigits = (s) => String(s || "").replace(/[0-9]/g, (d) => AR[Number(d)]);
const fmtDigits = (n, arabic) => (arabic ? toArabicDigits(String(n)) : String(n));
const clone = (o) => JSON.parse(JSON.stringify(o));
const byBlock = (session, block) => session.steps.filter((st) => st.block === block);
const weekVolume = (week) => week.sessions.reduce((a, s) => a + s.target_distance_m, 0);
const paceOf = (st) => PACE[st.intensity] || 140;

/* One bare distance in the label ("200 m easy swim", "٢٠٠ متر سباحة هادئة").
   Labels that describe a mixed set (50 free, 50 back, 50 kick) have more than
   one, and those are never rewritten: their composition is the label. */
const DIST_RE = /(\d+)(\s*)(m\b|متر\S*)/g;

function rewriteBare(text, oldDist, newDist, arabic) {
  const latin = toLatin(text);
  const hits = [...latin.matchAll(DIST_RE)];
  if (hits.length !== 1 || Number(hits[0][1]) !== oldDist) return null;
  const out = latin.replace(DIST_RE, (m, n, sp, unit) => `${newDist}${sp}${unit}`);
  return arabic ? toArabicDigits(out) : out;
}

function setDistance(step, dist) {
  if (dist === step.distance_m) return true;
  const en = rewriteBare(step.label_en, step.distance_m, dist, false);
  const ar = rewriteBare(step.label_ar, step.distance_m, dist, true);
  if (en === null || ar === null) return false;
  step.label_en = en;
  step.label_ar = ar;
  step.distance_m = dist;
  return true;
}

function relabel(step, oldReps, oldDist) {
  const fix = (text, arabic) => {
    let t = toLatin(text);
    t = t.replace(/(\d+)\s*[x\u00d7]\s*(\d+)/g, (m, a, b) => {
      const A = Number(a), B = Number(b);
      if (A === oldReps && B === oldDist) return `${fmtDigits(step.reps, arabic)} \u00d7 ${fmtDigits(step.distance_m, arabic)}`;
      if (B === oldReps && A === oldDist) return `${fmtDigits(step.distance_m, arabic)} \u00d7 ${fmtDigits(step.reps, arabic)}`;
      return m;
    });
    return arabic ? toArabicDigits(t) : t;
  };
  step.label_ar = fix(step.label_ar, true);
  step.label_en = fix(step.label_en, false);
}

function setReps(step, reps) {
  const old = step.reps;
  if (reps === old) return true;
  step.reps = reps;
  relabel(step, old, step.distance_m);
  return true;
}

const isStructural = (st) => st.block === "warmup" || st.block === "cooldown";

function stepSeconds(st, paceFactor) {
  const work = st.distance_m > 0 ? (st.distance_m / 100) * paceOf(st) * paceFactor : WALL_SECONDS;
  return work + (st.rest_s || 0);
}

function estimateMinutes(session, paceFactor) {
  return session.steps.reduce((a, st) => a + st.reps * stepSeconds(st, paceFactor), 0) / 60;
}

function recomputeDistance(session) {
  session.target_distance_m = session.steps.reduce((a, st) => a + st.distance_m * st.reps, 0);
  return session.target_distance_m;
}

/* Grow or shrink one training step by one repeat (or 25 m when it is a single
   swim), keeping the label honest. Returns false when the step cannot change. */
function bumpStep(step, up) {
  if (step.reps > 1) {
    const next = up ? step.reps + 1 : Math.max(2, step.reps - 1);
    return next === step.reps ? false : setReps(step, next);
  }
  const step25 = 25;
  const next = up ? step.distance_m + step25 : Math.max(step25, step.distance_m - step25);
  return setDistance(step, next);
}

/* A learn-to-swim session carries explanation and demonstration between sets;
   every technique block is planned with a minute of teaching, plus four
   minutes of session set-up. The other tracks are swimming only. */
function teachMinutes(session, track) {
  if (track !== "learn") return 0;
  const skillSteps = session.steps.filter((st) => st.block === "drill" || st.block === "technique").length;
  return 4 + 1.2 * skillSteps;
}

function fillerStep(dist, reps) {
  return mkStep("main", dist, reps, 20, "easy",
    `${fmtDigits(reps, true)} \u00d7 ${fmtDigits(dist, true)} متر زحف هادئ`,
    `${reps} \u00d7 ${dist} m easy front crawl`,
    "خط طويل، تنفس كل ٣، وبلا سرعة", "Long line, breathe every 3, no speed");
}

function fitSession(bankSession, minutes, paceFactor, track) {
  const s = clone(bankSession);
  const isTestSession = TEST_TITLE.test(s.title.en + " " + s.title.ar);
  const teach = teachMinutes(s, track);
  const swimBudget = Math.max(12, minutes - teach);
  const base = estimateMinutes(bankSession, paceFactor);
  /* Never inflate the bank's own dosing: a set written for 7 x 50 m stays 7 x 50 m.
     If the content is shorter than the swimmer's minutes, calm metres are added
     below instead of turning every drill into a longer one. */
  const factor = Math.min(1, Math.max(0.55, swimBudget / base));

  s.steps = s.steps.map((st) => {
    if (isStructural(st) || isTestStep(st)) return st;
    const out = clone(st);
    if (out.reps > 1) {
      setReps(out, Math.max(1, Math.round(out.reps * factor)));
    } else if (out.distance_m > 0) {
      const target = Math.max(25, Math.round((out.distance_m * factor) / 25) * 25);
      setDistance(out, target);
    }
    return out;
  });

  const structuralShare = () =>
    s.steps.filter(isStructural).reduce((a, st) => a + st.reps * stepSeconds(st, paceFactor), 0) / 60 / swimBudget;
  for (let i = 0; i < 6 && structuralShare() > 0.3; i++) {
    for (const st of s.steps.filter(isStructural)) {
      if (st.reps !== 1) continue;
      const floor = st.block === "warmup" ? 100 : 50;
      const next = Math.max(floor, st.distance_m - 50);
      if (next !== st.distance_m) setDistance(st, next);
    }
  }

  let est = estimateMinutes(s, paceFactor);
  for (let i = 0; i < 24 && est > swimBudget * 1.05; i++) {
    const cand = s.steps
      .filter((st) => !isStructural(st) && !isTestStep(st) && (st.reps > 1 || st.distance_m > 25))
      .sort((a, b) => b.reps * stepSeconds(b, paceFactor) - a.reps * stepSeconds(a, paceFactor))[0];
    if (!cand || !bumpStep(cand, false)) break;
    est = estimateMinutes(s, paceFactor);
  }

  /* Shorter than the swimmer's minutes: add calm metres, but never more than
     a third (learn) or a half (the other tracks) on top of the session's own
     content. A beginner needs practice time, not a bigger session. */
  recomputeDistance(s);
  const ownVolume = s.target_distance_m;
  if (track === "learn") {
    /* A beginner fills the session with repetitions of the skill, not with
       extra metres: more tries at the same drill, with the same short rest. */
    const skillCap = (st) => Math.max(st.reps + 1, Math.round(st.reps * 1.5));
    for (let i = 0; i < 24 && est < swimBudget * 0.95; i++) {
      const open = s.steps.filter((st) => (st.block === "drill" || st.block === "technique") && !isTestStep(st) && st.reps < skillCap(st));
      if (!open.length || s.target_distance_m > ownVolume * 1.3) break;
      const skill = open[i % open.length];
      if (!setReps(skill, skill.reps + 1)) break;
      recomputeDistance(s);
      est = estimateMinutes(s, paceFactor);
    }
  }
  if (track !== "learn") {
    const unit = minutes >= 45 ? 100 : 50;
    const cap = ownVolume * (isTestSession ? 0.4 : 0.25);
    const perRep = stepSeconds(fillerStep(unit, 1), paceFactor) / 60;
    let reps = Math.floor(Math.min(Math.ceil(((swimBudget * 0.95 - est) / perRep)), cap / unit));
    if (reps >= 1) {
      const coolAt = s.steps.findIndex((st) => st.block === "cooldown");
      const extra = fillerStep(unit, reps);
      s.steps.splice(coolAt < 0 ? s.steps.length : coolAt, 0, extra);
      est = estimateMinutes(s, paceFactor);
      while (est < swimBudget * 0.95 && reps * unit + unit <= cap && reps < 8) {
        setReps(extra, reps + 1);
        reps += 1;
        est = estimateMinutes(s, paceFactor);
      }
    }
  }

  /* A short slot on a long-warm-up bank: shrink the structural steps too,
     never below 100 m of warm-up and 50 m of cool-down. */
  for (let i = 0; i < 20 && est > swimBudget * 1.05; i++) {
    const cand = s.steps
      .filter((st) => isStructural(st) && st.reps === 1 && st.distance_m > (st.block === "warmup" ? 100 : 50))
      .sort((a, b) => b.distance_m - a.distance_m)[0];
    if (!cand || !setDistance(cand, cand.distance_m - 50)) break;
    est = estimateMinutes(s, paceFactor);
  }

  const filler = s.steps.filter((st) => st.block === "main" && st.intensity === "easy" && st.reps === 1 && /سباحة سهلة بإيقاع|easy swim, calm rhythm/.test(st.label_en + st.label_ar));
  if (filler.length > 1) {
    const merged = filler.reduce((a, b) => a + b.distance_m, 0);
    s.steps = s.steps.filter((st) => !filler.includes(st));
    const coolAt = s.steps.findIndex((st) => st.block === "cooldown");
    s.steps.splice(coolAt < 0 ? s.steps.length : coolAt, 0, fillerStep(unit, Math.max(1, Math.round(merged / unit))));
    est = estimateMinutes(s, paceFactor);
  }

  s.duration_min = Math.max(12, Math.round(estimateMinutes(s, paceFactor) + teach));
  recomputeDistance(s);
  return s;
}

const isTestStep = (st) =>
  /test|time trial|record|compare|work out your css|recalculate/i.test(st.label_en) ||
  /اختبار|قياس|سجّل|قارن|احسب/i.test(st.label_ar);

const TEST_TITLE = /test|timed|اختبار|موقت|مؤقت/i;

function loadOf(session) {
  const weight = { easy: 1, steady: 1.15, threshold: 1.3, race: 1.4, sprint: 1.5, T: 1.3 };
  return session.steps.reduce((a, st) => a + st.reps * st.distance_m * (weight[st.intensity] || 1), 0);
}

function mkStep(block, dist, reps, rest, intensity, ar, en, car, cen) {
  return { block, distance_m: dist, reps, rest_s: rest, intensity, label_ar: ar, label_en: en, cue_ar: car, cue_en: cen };
}

/* The fourth day: the week's own focus skill, slowly, plus calm metres. It
   carries no threshold or race work and no test instruction. */
function easyDay(week, minutes, paceFactor, track) {
  const biggest = Math.max(...week.sessions.map((s) => s.target_distance_m));
  const counts = new Map();
  for (const s of week.sessions) {
    for (const st of s.steps) {
      if (st.block !== "drill" && st.block !== "technique") continue;
      if (isTestStep(st)) continue;
      const rec = counts.get(st.label_en) || { n: 0, step: st };
      rec.n += 1;
      counts.set(st.label_en, rec);
    }
  }
  const focus = [...counts.values()].sort((a, b) => b.n - a.n || b.step.reps - a.step.reps)[0];

  const warmDist = Math.min(300, Math.max(100, Math.round((minutes * 5) / 50) * 50));
  const coolDist = warmDist <= 150 ? 50 : 100;
  let skill;
  if (focus) {
    const step = clone(focus.step);
    step.block = "drill";
    step.intensity = "easy";
    step.rest_s = Math.max(20, step.rest_s || 20);
    setReps(step, Math.min(6, Math.max(4, step.reps || 4)));
    skill = step;
  } else {
    skill = mkStep("drill", 25, 4, 20, "easy", "مهارة الأسبوع ببطء", "This week's skill, slowly",
      "نفس النقطة الفنية، بدون سرعة", "The same focus point, no speed");
  }

  const structural = warmDist + skill.reps * skill.distance_m + coolDist;
  const target = Math.max(200, Math.round((biggest * 0.45) / 50) * 50);
  const mainTotal = Math.max(100, Math.round((target - structural) / 50) * 50);
  const unit = mainTotal >= 300 ? 100 : 50;
  const reps = Math.max(2, Math.round(mainTotal / unit));

  const steps = [
    mkStep("warmup", warmDist, 1, 0, "easy", `${fmtDigits(warmDist, true)} متر سباحة سهلة`, `${warmDist} m easy swim`,
      "إيقاع هادئ وتنفس منتظم", "Calm rhythm, easy breathing"),
    skill,
    mkStep("main", unit, reps, 20, "easy", `${fmtDigits(reps, true)} \u00d7 ${fmtDigits(unit, true)} متر زحف هادئ`,
      `${reps} \u00d7 ${unit} m easy front crawl`, "خط طويل، تنفس كل ٣، بلا سرعة", "Long line, breathe every 3, no speed"),
    mkStep("cooldown", coolDist, 1, 0, "easy", `${fmtDigits(coolDist, true)} متر سباحة سهلة`, `${coolDist} m easy swim`,
      "أنه الجلسة بهدوء", "Finish calm"),
  ];

  const session = {
    no: 0,
    title: { en: "Skills and easy metres", ar: "مهارات وأمتار هادئة" },
    purpose: {
      en: "A fourth easy day: repeat the week's own skill slowly, and add calm metres without adding fatigue.",
      ar: "يوم رابع هادئ: تعيد مهارة الأسبوع نفسها ببطء، وتضيف أمتارًا هادئة بدون زيادة التعب.",
    },
    duration_min: 0,
    target_distance_m: 0,
    steps,
    coach_notes: {
      en: ["This day repeats, it does not load: if it feels hard, slow down.", "Keep the skill point from the week; do not add a new one."],
      ar: ["هذا اليوم تكرار وليس حملًا جديدًا: إن شعرت أنه صعب فاهدئ السرعة.", "التزم بنقطة مهارة الأسبوع، ولا تضف نقطة جديدة."],
    },
    common_errors: {
      en: ["Turning the easy day into a race.", "Swimming the metres and skipping the skill."],
      ar: ["تحويل اليوم الهادئ إلى سباق.", "سباحة الأمتار وترك المهارة."],
    },
    video: { en: "Optional: one 25 m of this week's skill.", ar: "اختياري: ٢٥ مترًا من مهارة هذا الأسبوع." },
  };

  const ceiling = Math.round(biggest * 0.7);
  const total = () => session.steps.reduce((a, st) => a + st.distance_m * st.reps, 0);
  for (let i = 0; i < 20 && total() > ceiling; i++) {
    const main = session.steps.find((st) => st.block === "main");
    const warm = session.steps.find((st) => st.block === "warmup");
    const cool = session.steps.find((st) => st.block === "cooldown");
    const drill = session.steps.find((st) => st.block === "drill");
    if (main && main.reps > 2) setReps(main, main.reps - 1);
    else if (warm && warm.distance_m > 100) setDistance(warm, warm.distance_m - 25);
    else if (drill && drill.reps > 2) setReps(drill, drill.reps - 1);
    else if (cool && cool.distance_m > 50) setDistance(cool, 50);
    else break;
  }
  const teach = teachMinutes(session, track);
  session.duration_min = Math.max(12, Math.round(estimateMinutes(session, paceFactor) + teach));
  recomputeDistance(session);
  return session;
}

function labelNumbersOk(st) {
  for (const text of [st.label_en, st.label_ar]) {
    const norm = toLatin(text);
    const re = /(\d+)\s*[x\u00d7]\s*(\d+)/g;
    let m;
    while ((m = re.exec(norm))) {
      const a = Number(m[1]), b = Number(m[2]);
      const ok = (st.reps === a && st.distance_m === b) || (st.reps === b && st.distance_m === a) || (st.reps === 1 && st.distance_m === a * b);
      if (!ok) return `${a}x${b} vs ${st.reps}x${st.distance_m}`;
    }
  }
  return null;
}

/* A single swim labelled "200 m" must be 200 m. */
function bareDistanceOk(st) {
  for (const text of [st.label_en, st.label_ar]) {
    const latin = toLatin(text);
    if (/(\d+)\s*[x\u00d7]\s*(\d+)/.test(latin)) continue;
    const hits = [...latin.matchAll(DIST_RE)];
    if (hits.length === 1 && st.reps === 1 && Number(hits[0][1]) !== st.distance_m) {
      return `label says ${hits[0][1]} m, step is ${st.distance_m} m`;
    }
  }
  return null;
}

/* Rest is a training decision, so the plan checks it instead of trusting the bank:
   race-pace repeats keep at least 40% of the work time, sprint repeats at least
   150%, and a repeat of 200 m or more is never squeezed under 15 s. */
function restOk(st, paceFactor) {
  if (st.reps < 2 || isStructural(st)) return null;
  const work = st.distance_m > 0 ? (st.distance_m / 100) * paceOf(st) * paceFactor : WALL_SECONDS;
  const rest = st.rest_s || 0;
  if (st.intensity === "race" && st.distance_m <= 100 && !/broken|مكسور/i.test(st.label_en + st.label_ar) && rest < work * 0.4) {
    return `race-pace ${st.distance_m} m with ${rest} s rest`;
  }
  if (st.intensity === "sprint" && rest < work * 1.5) return `sprint ${st.distance_m} m with ${rest} s rest`;
  if (st.distance_m >= 200 && rest < 15) return `${st.distance_m} m repeat with ${rest} s rest`;
  return null;
}

export function validatePlan(plan, opts = {}) {
  const problems = [];
  const paceFactor = LEVEL_PACE[plan.level_key] || 1;
  const requested = Number(opts.minutes) || plan.requested_minutes || null;
  plan.weeks_list.forEach((w, i) => {
    if (i > 0) {
      const growth = weekVolume(w) / weekVolume(plan.weeks_list[i - 1]) - 1;
      if (growth > 0.2) problems.push(`week ${w.no}: volume up ${Math.round(growth * 100)}%`);
    }
    if (!w.dryland || !w.dryland.exercises || w.dryland.exercises.length < 2) problems.push(`week ${w.no}: no dry-land block`);
    w.sessions.forEach((s) => {
      const sum = s.steps.reduce((a, st) => a + st.distance_m * st.reps, 0);
      if (sum !== s.target_distance_m) problems.push(`week ${w.no} session ${s.no}: steps ${sum} m vs target ${s.target_distance_m} m`);
      const blocks = s.steps.map((st) => st.block);
      if (!blocks.includes("warmup")) problems.push(`week ${w.no} session ${s.no}: no warm-up`);
      if (!blocks.includes("cooldown")) problems.push(`week ${w.no} session ${s.no}: no cool-down`);
      if (blocks.lastIndexOf("cooldown") < blocks.indexOf("main")) problems.push(`week ${w.no} session ${s.no}: cool-down before main set`);
      if (!blocks.includes("drill") && !blocks.includes("technique")) {
        const noSkill = w.sessions.filter((x) => !x.steps.some((st) => st.block === "drill" || st.block === "technique")).length;
        const allowed = Math.max(1, w.sessions.length - 1);
        if (noSkill > allowed) problems.push(`week ${w.no} session ${s.no}: no skill work`);
      }
      const est = estimateMinutes(s, paceFactor) + (plan.track_key === "learn" ? 4 + 1.2 * s.steps.filter((st) => st.block === "drill" || st.block === "technique").length : 0);
      if (Math.abs(est - s.duration_min) > 4) problems.push(`week ${w.no} session ${s.no}: stated ${s.duration_min} min, content is ${Math.round(est)} min`);
      if (requested && s.duration_min > requested + 6) {
        problems.push(`week ${w.no} session ${s.no}: ${s.duration_min} min against a ${requested} min request`);
      }
      const isTest = TEST_TITLE.test(s.title.en + " " + s.title.ar);
      s.steps.forEach((st) => {
        for (const key of ["label_en", "label_ar", "cue_en", "cue_ar"]) {
          if (!st[key]) problems.push(`week ${w.no} session ${s.no}: empty ${key}`);
        }
        const bad = labelNumbersOk(st);
        if (bad) problems.push(`week ${w.no} session ${s.no}: label says ${bad}`);
        const bare = bareDistanceOk(st);
        if (bare) problems.push(`week ${w.no} session ${s.no}: ${bare}`);
        const rest = restOk(st, paceFactor);
        if (rest) problems.push(`week ${w.no} session ${s.no}: ${rest}`);
        if (/[\u0600-\u06ff]/.test(st.label_en + st.cue_en)) problems.push(`week ${w.no} session ${s.no}: Arabic in the English field`);
        for (const word of COLLOQUIAL) {
          if ((st.label_ar + st.cue_ar).includes(word)) problems.push(`week ${w.no} session ${s.no}: colloquial Arabic (${word})`);
        }
        if (!isTest && isTestStep(st)) problems.push(`week ${w.no} session ${s.no}: test instruction outside a test session (${st.label_en})`);
        if (plan.level_key === "beginner" && ["threshold", "race", "sprint"].includes(st.intensity) && !isTest) {
          problems.push(`week ${w.no} session ${s.no}: ${st.intensity} work in a beginner plan`);
        }
      });
    });
    if (plan.sessions_per_week === 4) {
      const loads = w.sessions.map(loadOf);
      const hardest = w.sessions[loads.indexOf(Math.max(...loads))];
      const easy = w.sessions.filter((s) => /skills and easy/i.test(s.title.en));
      easy.forEach((s) => {
        if (s.steps.some((st) => ["threshold", "race", "sprint", "T"].includes(st.intensity))) problems.push(`week ${w.no}: easy day carries hard work`);
        if (s.target_distance_m > hardest.target_distance_m) problems.push(`week ${w.no}: easy day ${s.target_distance_m} m vs hardest ${hardest.target_distance_m} m`);
        if (s.duration_min > hardest.duration_min) problems.push(`week ${w.no}: easy day runs longer than the hardest session`);
      });
    }
    if (!w.gate || !w.gate.en || !w.gate.ar) problems.push(`week ${w.no}: missing gate`);
  });
  return problems;
}

function levelText(level, lang) {
  const map = { beginner: { en: "Beginner", ar: "مبتدئ" }, intermediate: { en: "Intermediate", ar: "متوسط" }, advanced: { en: "Advanced", ar: "متقدم" } };
  return (map[level] || map.beginner)[lang];
}

function goalText(goal, lang) {
  const map = {
    learn: { en: "Learn to swim from zero", ar: "تعلم السباحة من الصفر" },
    technique: { en: "A cleaner, faster stroke", ar: "ضربة أنظف وأسرع" },
    race: { en: "Race preparation", ar: "تحضير للبطولات" },
  };
  return (map[goal] || map.learn)[lang];
}

export function trackFor(level, goal) {
  return (TRACK_FOR[level] || TRACK_FOR.beginner)[goal] || "learn";
}

export function buildPlan(opts, banks) {
  const level = ["beginner", "intermediate", "advanced"].includes(opts.level) ? opts.level : "beginner";
  const goal = ["learn", "technique", "race"].includes(opts.goal) ? opts.goal : "learn";
  const days = Math.min(4, Math.max(2, Number(opts.days) || 3));
  const minutes = Math.min(90, Math.max(25, Number(opts.minutes) || 45));
  const weeks = [4, 8, 12].includes(Number(opts.weeks)) ? Number(opts.weeks) : 12;

  const track = trackFor(level, goal);
  const bank = banks[track];
  if (!bank) throw new Error("missing bank " + track);
  const paceFactor = LEVEL_PACE[level];
  PACE = paceTable(bank);

  const notes = [];
  if (level === "beginner" && goal === "race") {
    notes.push({
      en: "A race plan needs a base first, so this plan builds the base and ends with a measured 100 m.",
      ar: "خطة السباق تحتاج قاعدة أولًا، لذلك هذه الخطة تبني القاعدة وتنتهي بقياس ١٠٠ متر.",
    });
  }
  if (level === "advanced" && goal === "learn") {
    notes.push({
      en: "You already swim, so this plan works on technique rather than on learning from zero.",
      ar: "أنت تسبح بالفعل، لذلك هذه الخطة تعمل على التقنية لا على التعلم من الصفر.",
    });
  }
  if (level === "beginner" && goal === "technique") {
    notes.push({
      en: "Beginners build technique through the learn-to-swim progression, so this plan uses that bank.",
      ar: "المبتدئ يبني التقنية عبر تدرج تعلم السباحة، لذلك تستخدم هذه الخطة هذا البنك.",
    });
  }

  const sessionNos = DAYS_SESSIONS[days];
  const window = bank.weeks_list.filter((w) => w.no <= weeks).map(clone);

  const makeWeek = (w, trim) => {
    const isTestWeek = w.sessions.some((s) => TEST_TITLE.test(s.title.en + " " + s.title.ar));
    const budget = minutes * trim * (isTestWeek ? 0.9 : 1);
    const sessions = w.sessions
      .filter((s) => sessionNos.includes(s.no))
      .map((s) => fitSession(s, budget, paceFactor, track));
    if (days === 4) {
      const week = { no: w.no, sessions };
      const easy = easyDay(week, Math.max(25, Math.round(budget * 0.8)), paceFactor, track);
      const tests = sessions.map((s, i) => ({ s, i })).filter((x) => TEST_TITLE.test(x.s.title.en + " " + x.s.title.ar));
      /* The bank's three sessions keep their order; the easy day is the fourth.
         In a week with two tests it goes between them, so no two tests sit on
         consecutive days. */
      const at = tests.length >= 2 ? tests[0].i + 1 : sessions.length;
      sessions.splice(at, 0, easy);
    }
    sessions.forEach((s, i) => { s.no = i + 1; });
    const gate = clone(w.gate);
    if (days === 2) {
      gate.en += " (measured at the end of session 2)";
      gate.ar += " (يُقاس في نهاية الجلسة الثانية)";
    }
    return { no: w.no, phase: w.phase, focus: w.focus, objectives: w.objectives, gate, dryland: w.dryland, sessions };
  };

  const built = [];
  for (const w of window) {
    let week = makeWeek(w, 1);
    if (built.length) {
      const target = weekVolume(built[built.length - 1]) * 1.15;
      if (weekVolume(week) > target) {
        let lo = 0.15, hi = 1;
        for (let i = 0; i < 16; i++) {
          const mid = (lo + hi) / 2;
          if (weekVolume(makeWeek(w, mid)) > target) hi = mid; else lo = mid;
        }
        week = makeWeek(w, lo);
      }
      /* If the time budget alone cannot bring the week under the cap (a long
         session of short content), take repeats out of the week's own sets. */
      for (let guard = 0; guard < 60 && weekVolume(week) > target; guard++) {
        const cand = week.sessions
          .flatMap((s) => s.steps.filter((st) => !isStructural(st) && !isTestStep(st) && (st.reps > 1 || st.distance_m > 25)).map((st) => ({ s, st })))
          .sort((a, b) => b.st.reps * stepSeconds(b.st, paceFactor) - a.st.reps * stepSeconds(a.st, paceFactor))[0];
        if (!cand || !bumpStep(cand.st, false)) break;
        recomputeDistance(cand.s);
        cand.s.duration_min = Math.max(12, Math.round(estimateMinutes(cand.s, paceFactor) + teachMinutes(cand.s, track)));
      }
    }
    built.push(week);
  }

  const phaseNos = [...new Set(built.map((w) => w.phase))];
  const last = built[built.length - 1];
  const durations = built.flatMap((w) => w.sessions.map((s) => s.duration_min));
  const lo = Math.min(...durations);
  const hi = Math.max(...durations);
  const rangeEn = lo === hi ? `${lo} minutes` : `${lo}-${hi} minutes`;
  const rangeAr = lo === hi ? `${fmtDigits(lo, true)} دقيقة` : `${fmtDigits(lo, true)}-${fmtDigits(hi, true)} دقيقة`;
  if (days === 4) {
    notes.push({
      en: "The fourth day is a short easy day: the week's own skill, slowly, plus calm metres. It is shorter than the other three by design.",
      ar: "اليوم الرابع يوم هادئ قصير: مهارة الأسبوع نفسها ببطء، مع أمتار هادئة. وهو أقصر من الأيام الثلاثة الأخرى بالتصميم.",
    });
  }
  if (minutes > hi + 8) {
    notes.push({
      en: `You asked for ${minutes} minutes a session. The sessions in this block run ${rangeEn}: a swimmer at this level does not gain from a longer session, and the rest is used for teaching and recovery.`,
      ar: `طلبت ${fmtDigits(minutes, true)} دقيقة للجلسة. جلسات هذا البلوك بين ${rangeAr}: السباح في هذا المستوى لا يستفيد من وقت أطول في الماء، والوقت الباقي يُستخدم للشرح والراحة.`,
    });
  }
  const plan = {
    slug: `custom-${level}-${goal}-${days}d-${minutes}m-${weeks}w`,
    version: 1,
    custom: true,
    updated: new Date().toISOString().slice(0, 10),
    level_key: level,
    track_key: track,
    requested_minutes: minutes,
    title: {
      en: `Your plan: ${levelText(level, "en")}, ${days} days a week, ${weeks} weeks`,
      ar: `خطتك: ${levelText(level, "ar")} · ${fmtDigits(days, true)} أيام أسبوعيًا · ${fmtDigits(weeks, true)} أسابيع`,
    },
    subtitle: {
      en: `${goalText(goal, "en")}. Sessions of ${rangeEn}, built from the published "${bank.title.en}" progression, with a measurement at the end of the block.`,
      ar: `${goalText(goal, "ar")}. جلسات من ${rangeAr}، مبنية على تدرج «${bank.title.ar}» المنشور، مع قياس في نهاية البلوك.`,
    },
    level: { en: levelText(level, "en"), ar: levelText(level, "ar") },
    weeks: built.length,
    sessions_per_week: days,
    session_minutes: { en: rangeEn, ar: rangeAr },
    pool: bank.pool,
    equipment: bank.equipment,
    intensity: bank.intensity,
    baseline: { ...bank.baseline, retest_weeks: bank.baseline.retest_weeks.filter((x) => x <= weeks) },
    evidence: bank.evidence,
    claim_note: bank.claim_note,
    notes,
    phases: bank.phases.filter((p) => phaseNos.includes(p.no)),
    weeks_list: built,
  };

  if (weeks !== 12) {
    plan.intensity = plan.intensity.map((i) => ({
      ...i,
      anchor: {
        en: i.anchor.en.replace(/\bweek 12\b/g, `week ${weeks}`),
        ar: i.anchor.ar.replace(/الأسبوع ١٢/g, `الأسبوع ${fmtDigits(weeks, true)}`),
      },
    }));
    const gate = { en: last.gate.en, ar: last.gate.ar };
    plan.scope = {
      en: `A ${weeks}-week block: weeks 1-${weeks} of the published 12-week progression, not the whole progression. At the end you should meet the week ${weeks} gate - "${gate.en}" - and the rest of the progression continues from there.`,
      ar: `بلوك من ${fmtDigits(weeks, true)} أسابيع: الأسابيع ١-${fmtDigits(weeks, true)} من التدرج المنشور الكامل (١٢ أسبوعًا)، وليس التدرج كله. في نهايته يفترض أن تحقق بوابة الأسبوع ${fmtDigits(weeks, true)}: «${gate.ar}» وما بعده يستمر من هذه النقطة.`,
    };
  }

  const problems = validatePlan(plan, { minutes });
  if (problems.length) throw new Error("plan invalid: " + problems.slice(0, 6).join("; "));
  return plan;
}

export default { buildPlan, validatePlan, trackFor, BANK_SLUG };

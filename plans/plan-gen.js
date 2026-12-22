/* Personal plan generator.
 *
 * Builds a 4, 8 or 12 week plan from the published track banks (learn,
 * technique, race) for one swimmer: level, days a week, goal, session length.
 * Runs in the browser and in Node with no server. Every plan it returns is
 * checked against the same rules the static plans are built with, and it throws
 * instead of returning a plan that breaks them.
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

const toLatin = (s) => String(s || "").replace(/[٠-٩]/g, (d) => String(AR_DIGITS[d]));
const toArabicDigits = (s) => String(s || "").replace(/[0-9]/g, (d) => AR[Number(d)]);
const fmtDigits = (n, arabic) => (arabic ? toArabicDigits(String(n)) : String(n));
const clone = (o) => JSON.parse(JSON.stringify(o));
const label = (o, lang) => (o && typeof o === "object" ? o[lang] || o.en : o || "");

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

function scaleStep(step, factor) {
  const out = clone(step);
  const oldReps = step.reps;
  const oldDist = step.distance_m;
  const breakdown = /(\d+)\s*[x\u00d7]\s*(\d+)/.test(toLatin(step.label_en) + " " + toLatin(step.label_ar));
  if (step.reps > 1) {
    out.reps = Math.max(1, Math.round(step.reps * factor));
  } else if (step.distance_m > 0) {
    const floor = step.block === "warmup" || step.block === "cooldown" ? 50 : 25;
    out.distance_m = breakdown ? step.distance_m : Math.max(floor, Math.round((step.distance_m * factor) / 25) * 25);
  } else {
    out.reps = Math.max(1, Math.round(step.reps * factor));
  }
  if (out.reps !== oldReps || out.distance_m !== oldDist) relabel(out, oldReps, oldDist);
  return out;
}

function scaleSession(session, factor) {
  const s = clone(session);
  const warm = Math.min(1.2, Math.max(0.8, factor));
  s.steps = s.steps.map((st) => scaleStep(st, st.block === "warmup" || st.block === "cooldown" ? warm : factor));
  s.duration_min = Math.max(20, Math.round(session.duration_min * Math.min(1.4, factor)));
  s.target_distance_m = s.steps.reduce((a, st) => a + st.distance_m * st.reps, 0);
  return s;
}

const byBlock = (session, block) => session.steps.filter((st) => st.block === block);
const weekVolume = (week) => week.sessions.reduce((a, s) => a + s.target_distance_m, 0);

/* Day four is built from the week's own sessions: the warm-up of day one, a
   skill from day one, an easy set from day two and the cool-down of day one. */
function extraSession(week, minutes) {
  const [s1, s2] = week.sessions;
  const warm = byBlock(s1, "warmup").map(clone);
  const skill = byBlock(s1, "drill").concat(byBlock(s1, "technique"))[0];
  const easy = byBlock(s2, "main").concat(byBlock(s2, "technique"))[0];
  const cool = byBlock(s1, "cooldown").map(clone);
  const steps = [
    ...warm,
    skill ? { ...clone(skill), block: "drill" } : null,
    easy ? { ...clone(easy), block: "main" } : null,
    ...cool,
  ].filter(Boolean);
  return {
    no: 4,
    title: { en: "Skills and easy volume", ar: "مهارات وحجم خفيف" },
    purpose: {
      en: "A fourth easy day: repeat the week's skill slowly, and add calm metres without adding fatigue.",
      ar: "يوم رابع خفيف: تعيد مهارة الأسبوع ببطء، وتضيف أمتارًا هادئة بدون تعب.",
    },
    duration_min: minutes,
    target_distance_m: steps.reduce((a, st) => a + st.distance_m * st.reps, 0),
    steps,
    coach_notes: {
      en: ["This day is a repeat, not a new load: if it feels hard, slow down."],
      ar: ["هذا اليوم تكرار لا حمل جديد: إن شعرت أنه صعب، فاهدئ السرعة."],
    },
    common_errors: {
      en: ["Turning the easy day into a race.", "Skipping the skill and only swimming laps."],
      ar: ["تحويل اليوم الخفيف إلى سباق.", "ترك المهارة والسباحة فقط."],
    },
    video: { en: "Optional: one 25 m of this week's skill.", ar: "اختياري: ٢٥ مترًا من مهارة هذا الأسبوع." },
  };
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

export function validatePlan(plan) {
  const problems = [];
  plan.weeks_list.forEach((w, i) => {
    if (i > 0) {
      const growth = weekVolume(w) / weekVolume(plan.weeks_list[i - 1]) - 1;
      if (growth > 0.2) problems.push(`week ${w.no}: volume up ${Math.round(growth * 100)}%`);
    }
    w.sessions.forEach((s) => {
      const sum = s.steps.reduce((a, st) => a + st.distance_m * st.reps, 0);
      if (sum !== s.target_distance_m) problems.push(`week ${w.no} session ${s.no}: steps ${sum} m vs target ${s.target_distance_m} m`);
      const blocks = s.steps.map((st) => st.block);
      if (!blocks.includes("warmup")) problems.push(`week ${w.no} session ${s.no}: no warm-up`);
      if (!blocks.includes("cooldown")) problems.push(`week ${w.no} session ${s.no}: no cool-down`);
      if (blocks.lastIndexOf("cooldown") < blocks.indexOf("main")) problems.push(`week ${w.no} session ${s.no}: cool-down before main set`);
      s.steps.forEach((st) => {
        for (const key of ["label_en", "label_ar", "cue_en", "cue_ar"]) {
          if (!st[key]) problems.push(`week ${w.no} session ${s.no}: empty ${key}`);
        }
        const bad = labelNumbersOk(st);
        if (bad) problems.push(`week ${w.no} session ${s.no}: label says ${bad}`);
        if (/[\u0600-\u06ff]/.test(st.label_en + st.cue_en)) problems.push(`week ${w.no} session ${s.no}: Arabic in the English field`);
        for (const word of COLLOQUIAL) {
          if ((st.label_ar + st.cue_ar).includes(word)) problems.push(`week ${w.no} session ${s.no}: colloquial Arabic (${word})`);
        }
      });
    });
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
  const factorFor = (s) => Math.min(1.5, Math.max(0.6, minutes / (s.duration_min || 45)));

  const makeWeek = (w, scale) => {
    const sessions = w.sessions
      .filter((s) => sessionNos.includes(s.no))
      .map((s) => {
        const scaled = scaleSession(s, factorFor(s) * scale);
        scaled.duration_min = Math.min(minutes + 5, scaled.duration_min);
        return scaled;
      });
    if (days === 4) sessions.push(extraSession({ ...w, sessions }, Math.max(30, Math.round(minutes * 0.8))));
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
      const target = weekVolume(built[built.length - 1]) * 1.18;
      if (weekVolume(week) > target) {
        let lo = 0.3, hi = 1;
        for (let i = 0; i < 16; i++) {
          const mid = (lo + hi) / 2;
          if (weekVolume(makeWeek(w, mid)) > target) hi = mid; else lo = mid;
        }
        week = makeWeek(w, lo);
      }
    }
    built.push(week);
  }

  const phaseNos = [...new Set(built.map((w) => w.phase))];
  const plan = {
    slug: `custom-${level}-${goal}-${days}d-${minutes}m-${weeks}w`,
    version: 1,
    custom: true,
    updated: new Date().toISOString().slice(0, 10),
    title: {
      en: `Your plan: ${levelText(level, "en")}, ${days} days a week, ${weeks} weeks`,
      ar: `خطتك: ${levelText(level, "ar")} · ${fmtDigits(days, true)} أيام أسبوعيًا · ${fmtDigits(weeks, true)} أسابيع`,
    },
    subtitle: {
      en: `${goalText(goal, "en")}. ${minutes} minutes a session, built from the published "${bank.title.en}" progression, with a measurement at the end of the block.`,
      ar: `${goalText(goal, "ar")}. ${fmtDigits(minutes, true)} دقيقة للجلسة، مبنية على تدرج «${bank.title.ar}» المنشور، مع قياس في نهاية البلوك.`,
    },
    level: { en: levelText(level, "en"), ar: levelText(level, "ar") },
    weeks: built.length,
    sessions_per_week: days,
    session_minutes: { en: `${minutes} minutes`, ar: `${fmtDigits(minutes, true)} دقيقة` },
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
  }

  const problems = validatePlan(plan);
  if (problems.length) throw new Error("plan invalid: " + problems.slice(0, 6).join("; "));
  return plan;
}

export default { buildPlan, validatePlan, trackFor, BANK_SLUG };

import fs from "node:fs";
import { buildPlan, validatePlan } from "./plan-gen.js";

const banks = {};
for (const [key, slug] of Object.entries({ learn: "freestyle-foundation-12w", technique: "freestyle-technique-12w", race: "race-prep-12w" })) {
  banks[key] = JSON.parse(fs.readFileSync(new URL(`./${slug}.json`, import.meta.url), "utf8"));
}

const levels = ["beginner", "intermediate", "advanced"];
const goals = ["learn", "technique", "race"];
const daysList = [2, 3, 4];
const minutesList = [30, 45, 60, 75];
const weeksList = [4, 8, 12];

let built = 0, failed = 0;
const rows = [];
for (const level of levels) for (const goal of goals) for (const days of daysList) for (const minutes of minutesList) for (const weeks of weeksList) {
  try {
    const plan = buildPlan({ level, goal, days, minutes, weeks }, banks);
    built++;
    rows.push({ level, goal, days, minutes, weeks, slug: plan.slug, weeks_out: plan.weeks_list.length, sessions: plan.sessions_per_week,
      volume: plan.weeks_list.map((w) => w.sessions.reduce((a, s) => a + s.target_distance_m, 0)) });
  } catch (e) {
    failed++;
    if (failed <= 8) console.log("FAIL", level, goal, days, minutes, weeks, "-", e.message);
  }
}
console.log(`built ${built}, failed ${failed}`);

const samples = [
  { level: "beginner", goal: "learn", days: 2, minutes: 30, weeks: 4 },
  { level: "intermediate", goal: "technique", days: 4, minutes: 60, weeks: 12 },
  { level: "beginner", goal: "learn", days: 3, minutes: 45, weeks: 8 },
];
for (const opts of samples) {
  const plan = buildPlan(opts, banks);
  fs.writeFileSync(`/tmp/sample-${opts.level}-${opts.days}d.json`, JSON.stringify(plan, null, 1));
  const vols = plan.weeks_list.map((w) => w.sessions.reduce((a, s) => a + s.target_distance_m, 0));
  console.log(`\n${opts.level}/${opts.goal} ${opts.days}d ${opts.minutes}m ${opts.weeks}w -> ${plan.slug}`);
  console.log("  title:", plan.title.ar);
  console.log("  weekly volume:", vols.join(", "), "| growth:", vols.map((v, i) => i ? Math.round((v / vols[i - 1] - 1) * 100) + "%" : "-").join(", "));
  console.log("  sessions/week:", plan.weeks_list[0].sessions.length, "| week 1 titles:", plan.weeks_list[0].sessions.map((s) => s.title.ar).join(" / "));
  const w1 = plan.weeks_list[0];
  console.log("  session length:", plan.session_minutes.en, "| scope:", plan.scope ? "yes" : "full 12 weeks");
  for (const w of plan.weeks_list) {
    const v = w.sessions.reduce((a, x) => a + x.target_distance_m, 0);
    console.log(`  W${w.no} vol=${v} ` + w.sessions.map((x) => `S${x.no}[${x.duration_min}m ${x.target_distance_m}m]`).join(" "));
  }
  for (const s of w1.sessions) console.log(`   S${s.no} ${s.duration_min}m ${s.target_distance_m}m steps=${s.steps.length}`);
}

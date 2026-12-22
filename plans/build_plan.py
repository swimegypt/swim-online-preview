#!/usr/bin/env python3
"""Build the online plan files from authored track sources."""
import json, os, re, sys, importlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)

TRACK_FILES = ["track_a", "track_b", "track_c"]

AR_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")

# The UI and the plans are written in Modern Standard Arabic, not Egyptian dialect.
COLLOQUIAL = ["مفيش", "كويس", "الشغل", "واجي", "دلوقتي", "كده", "بتاع", "عشان", "علشان", "خلص"]


def B(en, ar):
    return {"en": en, "ar": ar}


def step(block, dist, reps, rest, inten, en, ar, cen, car):
    return {"block": block, "label_en": en, "label_ar": ar, "distance_m": dist,
            "reps": reps, "rest_s": rest, "intensity": inten, "cue_en": cen, "cue_ar": car}


def pairs(items):
    return {"en": [p[0] for p in items], "ar": [p[1] for p in items]}


def pairs_ar_first(items):
    """Session notes, errors and video prompts are authored Arabic first."""
    return {"en": [p[1] for p in items], "ar": [p[0] for p in items]}


def one_ar_first(pair):
    return {"en": pair[1], "ar": pair[0]}


def build_track(T):
    phases = [{"no": p[0], "weeks": [p[1], p[2]], "title": B(p[3], p[4]), "focus": B(p[5], p[6])}
              for p in T["phases"]]
    weeks_out, problems = [], []
    prev_vol = None
    for w in T["weeks"]:
        sessions_out = []
        for s in w["sessions"]:
            tpl = T["templates"][w["phase"]]
            role = s["role"]
            steps = list(tpl[role]) + list(s["steps"]) + list(tpl["C"])
            dist = sum(st["distance_m"] * st["reps"] for st in steps)
            blocks = [st["block"] for st in steps]
            if "warmup" not in blocks or "cooldown" not in blocks:
                problems.append(f"{T['slug']} W{w['no']}S{s['no']}: missing warm-up or cool-down")
            if blocks.index("cooldown") < blocks.index("main"):
                problems.append(f"{T['slug']} W{w['no']}S{s['no']}: cool-down before main set")
            for st in steps:
                if st["block"] in ("main", "technique", "drill") and st["rest_s"] == 0 and st["reps"] > 1:
                    problems.append(f"{T['slug']} W{w['no']}S{s['no']}: no rest on a repeat set")
                if not st["cue_en"] or not st["cue_ar"] or not st["label_en"] or not st["label_ar"]:
                    problems.append(f"{T['slug']} W{w['no']}S{s['no']}: empty cue or label")
                for label in (st["label_en"], st["label_ar"]):
                    norm = label.translate(AR_DIGITS)
                    for m in re.finditer(r"(\d+)\s*[x\u00d7]\s*(\d+)", norm):
                        a, b = int(m.group(1)), int(m.group(2))
                        ok = ((st["reps"] == a and st["distance_m"] == b) or
                              (st["reps"] == b and st["distance_m"] == a) or
                              (st["reps"] == 1 and st["distance_m"] == a * b))
                        if not ok:
                            problems.append(f"{T['slug']} W{w['no']}S{s['no']}: label says {a}x{b} but the set is {st['reps']}x{st['distance_m']} ({label[:40]})")
                if any("\u0600" <= ch <= "\u06ff" for ch in st["label_en"] + st["cue_en"]):
                    problems.append(f"{T['slug']} W{w['no']}S{s['no']}: Arabic text in the English field")
                for word in COLLOQUIAL:
                    if word in st["label_ar"] + st["cue_ar"]:
                        problems.append(f"{T['slug']} W{w['no']}S{s['no']}: colloquial Arabic ({word})")
                if not any("\u0600" <= ch <= "\u06ff" for ch in st["label_ar"] + st["cue_ar"]):
                    problems.append(f"{T['slug']} W{w['no']}S{s['no']}: English-only text in the Arabic field")
            for item in s["notes"] + s["errors"]:
                if any("\u0600" <= ch <= "\u06ff" for ch in item[1]):
                    problems.append(f"{T['slug']} W{w['no']}S{s['no']}: Arabic text in the English note or error")
            if any("\u0600" <= ch <= "\u06ff" for ch in s["video"][1]):
                problems.append(f"{T['slug']} W{w['no']}S{s['no']}: Arabic text in the English video prompt")
            sessions_out.append({
                "no": s["no"],
                "title": B(*s["title"]),
                "purpose": B(*s["purpose"]),
                "duration_min": s["duration"],
                "target_distance_m": dist,
                "steps": steps,
                "coach_notes": pairs_ar_first(s["notes"]),
                "common_errors": pairs_ar_first(s["errors"]),
                "video": one_ar_first(s["video"]),
            })
        prose = [w["focus"][1], w["gate"][1], w["dryland"]["focus"]["ar"], w["dryland"]["note"]["ar"]] + \
                [o[1] for o in w["objectives"]] + [e["name"]["ar"] + e["dose"]["ar"] for e in w["dryland"]["exercises"]]
        for text in prose:
            for word in COLLOQUIAL:
                if word in text:
                    problems.append(f"{T['slug']} W{w['no']}: colloquial Arabic ({word}) in the week text")
        vol = sum(x["target_distance_m"] for x in sessions_out)
        weeks_out.append({
            "no": w["no"], "phase": w["phase"],
            "focus": B(*w["focus"]),
            "objectives": pairs(w["objectives"]),
            "gate": B(*w["gate"]),
            "dryland": w["dryland"],
            "sessions": sessions_out,
            "_volume": vol,
        })
        growth = None if prev_vol is None else round((vol / prev_vol - 1) * 100)
        if growth is not None and growth > 20:
            problems.append(f"{T['slug']} W{w['no']}: weekly volume +{growth}% (cap is 20%)")
        prev_vol = vol
    total = sum(w["_volume"] for w in weeks_out)
    for w in weeks_out:
        w.pop("_volume")
    out = {
        "slug": T["slug"], "version": 2, "updated": T["updated"],
        "title": B(*T["title"]), "subtitle": B(*T["subtitle"]), "level": B(*T["level"]),
        "weeks": 12, "sessions_per_week": 3,
        "session_minutes": B(*T["session_minutes"]),
        "pool": B(*T["pool"]),
        "equipment": {"en": T["equipment"][0], "ar": T["equipment"][1]},
        "intensity": [{"code": c[0], "name": B(c[1], c[2]), "anchor": B(c[3], c[4])} for c in T["intensity"]],
        "phases": phases,
        "baseline": {
            "tests": [{"name": B(t[0], t[1]), "how": B(t[2], t[3])} for t in T["baseline"]["tests"]],
            "retest_weeks": T["baseline"]["retest_weeks"],
            "note": B(*T["baseline"]["note"]),
        },
        "evidence": [{"title": e[0], "url": e[1], "finding": B(e[2], e[3])} for e in T["evidence"]],
        "claim_note": B(*T["claim_note"]),
        "weeks_list": weeks_out,
    }
    return out, problems, total


def main():
    index_tracks, problems, report = [], [], []
    for name in TRACK_FILES:
        try:
            mod = importlib.import_module(name)
        except ModuleNotFoundError:
            print(f"skip {name} (not written yet)")
            continue
        T = mod.TRACK
        out, probs, total = build_track(T)
        problems += probs
        vols = [sum(s["target_distance_m"] for s in w["sessions"]) for w in out["weeks_list"]]
        report.append((out["slug"], vols, total))
        with open(os.path.join(HERE, out["slug"] + ".json"), "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
        index_tracks.append({
            "slug": out["slug"],
            "title": out["title"],
            "subtitle": out["subtitle"],
            "level": out["level"],
            "weeks": out["weeks"],
            "sessions_per_week": out["sessions_per_week"],
            "session_minutes": out["session_minutes"],
            "url": "plans/" + out["slug"] + ".json",
        })
    index = {"version": 2, "updated": "2026-12-22", "default": index_tracks[0]["slug"], "tracks": index_tracks}
    with open(os.path.join(ROOT, "plan.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, indent=1)

    for slug, vols, total in report:
        growth = [None] + [round((vols[i] / vols[i - 1] - 1) * 100) for i in range(1, len(vols))]
        print(f"{slug}: total {total} m")
        print("  weekly:", vols)
        print("  growth:", growth)
    if problems:
        print("\nPROBLEMS:")
        for p in problems:
            print(" -", p)
        sys.exit(1)
    print("\nOK")


if __name__ == "__main__":
    main()

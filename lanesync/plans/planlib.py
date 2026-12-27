def B(en, ar):
    return {"en": en, "ar": ar}


def step(block, dist, reps, rest, inten, ar, en, car, cen):
    # Track sources pass the Arabic label and cue first, then the English ones.
    return {"block": block, "label_en": en, "label_ar": ar, "distance_m": dist,
            "reps": reps, "rest_s": rest, "intensity": inten, "cue_en": cen, "cue_ar": car}


def pairs(items):
    return {"en": [p[0] for p in items], "ar": [p[1] for p in items]}


def SESS(no, title, purpose, dur, role, steps, notes, errors, video):
    return {"no": no, "title": title, "purpose": purpose, "duration": dur, "role": role,
            "steps": steps, "notes": notes, "errors": errors, "video": video}


def WK(no, phase, focus, objectives, gate, sessions, dryland):
    return {"no": no, "phase": phase, "focus": focus, "objectives": objectives,
            "gate": gate, "sessions": sessions, "dryland": dryland}


def DL(minutes, focus_en, focus_ar, exercises, note_en, note_ar):
    return {"minutes": minutes, "focus": B(focus_en, focus_ar),
            "exercises": [{"name": B(e[0], e[1]), "dose": B(e[2], e[3])} for e in exercises],
            "note": B(note_en, note_ar)}

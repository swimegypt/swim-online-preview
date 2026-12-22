# Swim Egypt Online | Temporary preview

This repository contains the static product preview for online swim coaching and underwater video review. It is not the academy’s official website. No upload, account, payment or analytics is active. The preview is not linked from the academy website.

## Training plans

`plan.json` is the index the app reads: it lists the three tracks and points at
`plans/<slug>.json`. Each track is 12 weeks x 3 sessions, with a weekly focus,
three measurable objectives, a numeric gate, a short dry-land block, and full
sessions (warm-up, main sets, cool-down, cues, coach notes, common errors, video
checkpoint) in Arabic and English.

Sources live in `plans/track_a.py`, `plans/track_b.py` and `plans/track_c.py`.
Edit those, then rebuild:

    python3 plans/build_plan.py

The build writes the track files and the index, and fails if a plan breaks its
own rules: a session without warm-up or cool-down, a repeat set without rest, a
step with an empty label or cue, English text in an Arabic field, or weekly
volume rising more than 20% from the week before.

# Watch sync (COROS, WHOOP), file import, and the workout file

The **Watch** tab connects a swimmer's own watch account and pulls their swims into
the platform: date, distance, time, average heart rate. Free stack only — no fee,
no company account, no card. COROS is live-ready today; WHOOP is built and switches
on the moment a WHOOP client id and secret are set. Any other watch is covered by
the **file import**: FIT, TCX or GPX, read in the browser.

## What was checked against the live services (Dec 22, 2026)

| Fact | Evidence |
|---|---|
| COROS runs a self-service OAuth server for third-party apps, no application or approval | `https://mcp.coros.com/.well-known/oauth-authorization-server` returned 200 with `registration_endpoint: https://mcpus.coros.com/connect/register`, PKCE `S256`, scopes `openid mcp.tools offline_access` |
| A client can register itself | `POST https://mcpus.coros.com/connect/register` returned **201** with a `client_id` and no human review |
| The authorization step starts and hands off to COROS's own sign-in/consent | `GET .../oauth2/authorize?...` returned **302** to `https://openus.coros.com/oauth2/authorize` |
| The token endpoint is live and rejects bad codes | `POST .../oauth2/token` with a bogus code returned **400 invalid_grant** |
| COROS says the MCP path is free | COROS Help Center, "Build on COROS MCP" (updated Sep 2, 2026) and the MCP FAQ: "COROS MCP itself is free of charge" |
| The paid/company path is the Partner API | COROS Help Center, "Partner API Access": registered company + authorized representative + review |
| Regions | `mcpcn` (mainland China), `mcpeu` (Europe), `mcpus` (United States and other regions — the default for Egypt) |
| WHOOP apps are created in the Developer Dashboard, sandbox tier, no review | WHOOP docs, "App Approval": "Every new app starts on the Sandbox tier, which allows up to 10 WHOOP members to connect. You can build and test on Sandbox without submitting a request." |
| WHOOP has no API fee listed anywhere on the developer site | developer.whoop.com overview and getting-started pages describe no charge, only the membership requirement below |
| WHOOP needs a **paid WHOOP membership** to develop at all | WHOOP docs, "Overview": "You must have a WHOOP membership to develop an app on the Developer Platform. Your WHOOP account is also your WHOOP developer login." |
| WHOOP OAuth is a confidential client (client id + secret, no dynamic registration) | WHOOP docs, "Getting Started": Client ID and Client Secret from the dashboard; "your Client Secret should never be logged or shared… It should only be used server side" |
| WHOOP endpoints are live | `GET https://api.prod.whoop.com/oauth/oauth2/auth` with a fake client → **302** `invalid_client`; `POST /oauth/oauth2/token` → **401** `invalid_client`; `GET /developer/v2/activity/workout/list` → **401** "Authorization was not valid" |
| WHOOP scopes | `read:workout read:profile offline` (offline is what returns a refresh token) |
| Polar AccessLink is self-service and free | Polar docs: "Any registered Polar Flow user can create API client to AccessLink by filling application details at admin.polaraccesslink.com"; OAuth2 at `flow.polar.com/oauth2/authorization`, exercises at `GET /v3/exercises` |

Not verified tonight, because it needs a real watch account: the token exchange
actually returning a token, and the exact shape COROS returns from
`querySportRecords`. The parser below is built on the documented output format and
keeps the raw text on every row so nothing is lost if the format shifts.

## Files

- `supabase/migrations/20261222_watch_sync.sql` — tables, RLS, column grants
- `supabase/functions/watch/index.ts` — OAuth start/callback/sync/disconnect for both providers + the COROS MCP client
- `app.html` — the Watch tab (connect card, connection state, activity list, weekly metres)

## Deploy

```bash
supabase link --project-ref <project-ref>
supabase db push                       # or paste the migration into the SQL editor
supabase secrets set WATCH_APP_URL=https://swimegypt.github.io/swim-online-preview/app.html
# optional, only to switch WHOOP on:
supabase secrets set WHOOP_CLIENT_ID=... WHOOP_CLIENT_SECRET=...
supabase functions deploy watch --no-verify-jwt
```

`--no-verify-jwt` is required: the OAuth callback arrives from COROS without a
Supabase token. `/start`, `/sync` and `/disconnect` verify the caller themselves
with `auth.getUser()`, and the callback trusts only a single-use `state` row.

The COROS client registers itself on first use and is cached in
`watch_oauth_clients`; set `COROS_CLIENT_ID_US` / `_EU` / `_CN` only if you want to
pin a pre-registered client. WHOOP has no self-registration: the two secrets above
are required, and the WHOOP button stays hidden (`GET /watch/providers` returns
`whoop:false`) until they exist. The WHOOP redirect URI to register is
`<project>.supabase.co/functions/v1/watch/callback`.

## How it works

1. The swimmer taps **Connect COROS** and picks where their COROS account lives.
2. The function registers (or reuses) an OAuth client, mints PKCE + `state`, and
   sends the swimmer to COROS to sign in and approve.
3. COROS returns to `/watch/callback`; the function exchanges the code, stores the
   tokens in `watch_connections` (never readable by the browser), then runs a first
   sync over the last 90 days.
4. Sync opens an MCP session (`initialize` → `notifications/initialized` →
   `tools/call querySportRecords`), parses the records, and upserts them into
   `watch_activities` keyed by `(user_id, provider, provider_activity_id)`.
5. The Watch tab shows the connection, the last sync, the metres from the watch
   this week, and the swims themselves. **Disconnect** revokes the token at COROS
   and deletes the row.

## File import (any watch)

The Watch tab takes a workout file and turns it into the same activity row the
watch syncs produce. Parsing happens in the browser; the file is never uploaded.

| Format | Parser | Sport comes from |
|---|---|---|
| FIT | `fit-file-parser@7.1.0` (MIT), vendored as `fit-parser.esm.js` and loaded on demand | `session.sport` / `sub_sport` |
| TCX | built-in `DOMParser` | `Activity@Sport` |
| GPX | built-in `DOMParser` | `<trk><type>` (often missing) |

Rules, all covered by the tests below:

- Distance comes from the file (FIT `total_distance`, TCX `Lap/DistanceMeters`,
  GPX summed with the haversine formula).
- A file whose sport is not swimming is refused with the sport it actually is.
- A file with no distance is refused, nothing is saved.
- A file that does not say its sport (common in GPX) asks the swimmer first and
  saves nothing unless they confirm.
- A file that is not FIT/TCX/GPX, or is corrupt, is refused.
- The same file imported twice is recognised by its SHA-256 and not duplicated.

Samples used for testing, all real files from the internet:

- `https://raw.githubusercontent.com/tormoder/fit/master/testdata/fitsdk/activity_poolswim_with_hr.fit`
  → saved: 2016-08-13, 1700 m, 58 min, avg HR 103.
- `https://raw.githubusercontent.com/tormoder/fit/master/testdata/fitsdk/Activity.fit`
  (running) → refused: "That looks like running, not swimming."
- `https://raw.githubusercontent.com/La0/garmin-uploader/master/tests/sample_file.tcx`
  (running) → refused. The same file with `Sport="Swimming"` → saved 5066 m.
- `https://raw.githubusercontent.com/tkrajina/gpxpy/dev/test_files/cerknicko-jezero.gpx`
  (no sport type) → asked first; declined = nothing saved, accepted = saved.
- A TCX with every `DistanceMeters` set to 0 → refused.
- Random bytes → refused.

## Putting the workout on the watch

**COROS cannot take a swimming workout from us.** Its free MCP path can create
workouts, but the tool guide is explicit:

- `createSingleWorkout`: "Creates one workout per call, supporting running,
  cycling, and trail running."
- `createScheduledWorkout`: "Creates one workout per call, supporting running,
  cycling, and trail running."
- `queryWorkoutLibrary`: "Existing swimming, strength, and other workouts can be
  queried. Creation and editing support running, cycling, and trail running."

Scheduling an existing swimming library workout is allowed, but we cannot create
one, so there is nothing to schedule. The paid Partner API has a workout upload
endpoint, but that needs a company and approval, so it is out.

Checked live: `POST https://mcpus.coros.com/mcp` without a user token answers
**401**, so no write could be attempted without a real COROS account.

**So the session is exported as a FIT workout file** — a standard structured
workout any watch app can import. The button is in the session card: **Watch file
(.fit)**.

What the file contains:

| Plan step | FIT workout_step |
|---|---|
| distance step | `duration_type=distance`, value in cm |
| drill with no distance | `duration_type=open` (press lap when done) |
| rest | `duration_type=time`, `intensity=rest` |
| set with reps > 1 | work + rest, then a `repeat_until_steps_cmplt` step pointing back at the first step of the set with the rep count |
| block warmup / cooldown / hard | intensity warmup / cooldown / interval |

Workout message: sport = swimming, sub_sport = lap swimming, pool 25 m, session
name. Each step carries its plan label so the watch shows it.

Verified on the generated file (parsed back with the same FIT library):

- Week 1 session 1: 20 steps, 230 m total, matching the plan's 230 m; repeats
  come back as 8, 4, 4, 2 and 6 exactly as written in the plan.
- Race prep week 6 session 2: 12 steps, 2200 m total, repeats 8 and 2.
- Header CRC and file CRC both validate; the file starts with `.FIT`.
- The largest session in all three plans is 20 steps, under the 50-step limit
  Garmin uses.

Not verified: opening the file on a physical watch. That needs a device.

## Devices and goggles: what is actually possible

| Device | Path today | Evidence |
|---|---|---|
| COROS | Direct link (free) | COROS MCP OAuth, dynamic client registration, no approval |
| WHOOP | File import | WHOOP docs: "You must have a WHOOP membership to develop an app on the Developer Platform." No membership, no app registration |
| Garmin | File import | Garmin Connect Developer Program (Starter for organisations, Personal for one's own data) |
| Polar | File import now | AccessLink is self-service and free, but the admin console needs a Polar Flow login and testing needs a Polar watch |
| Suunto | File import | Suunto API FAQ: "We can provide access to companies/organizations... However we do not provide this for personal use." |
| Amazfit / Zepp | File import | Zepp Thirdparty Open Platform is built for partners |
| Huawei | File import | Huawei developer account and app review |
| Samsung | File import | Samsung developer programme |
| Apple Watch | File import | Needs a native iPhone app; Health exports TCX/GPX |
| FORM goggles | File import | FORM Support: "you can export... as a FIT file or as a CSV", sent by email as a zip. Workouts come in from TrainingPeaks/Tridot, or the in-app builder |
| HoloSwim / HoloSport | File import | HoloSport: syncs Strava and Apple Health; "Export the activity as a FIT / GPX file from the HoloSport PC Data Center" |
| Speedo iQ | Not usable yet | Speedo iQ FAQ lists Strava sharing only, no file export |

FORM's FIT export arrives zipped by email; unzip it and import the `.fit`. Its CSV
export is not read by the importer.

## Known gaps

- The COROS sport code for swimming is not documented in the MCP tool guide. Every
  activity is stored with its `sport_code`; once one real account is connected we
  set the swim codes and filter the list. Until then the tab lists everything that
  came back from the watch.
- No webhook: the app polls on **Sync now** and after connecting. COROS MCP has no
  push notifications (its Partner API does, but that needs a company).
- WHOOP: unverified end to end for the same reason as COROS — no membership, so no
  client id/secret and no member account to authorize. The workout mapping follows
  the published v2 workout object (`id`, `start`, `end`, `sport_name`,
  `score.distance_meter`, `score.average_heart_rate`).
- The FIT workout file has not been imported into a real watch app yet.
- File import covers Garmin, Polar, Suunto, Amazfit/Zepp, Huawei, Samsung, COROS
  and Apple Health exports (saved as TCX/GPX). Apple Health's own `export.xml` is
  not read: it is huge and needs converting first.
- Polar: same shape, not built. It needs a Polar Flow account to create the client
  and a Polar device to test with.

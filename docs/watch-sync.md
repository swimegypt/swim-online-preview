# Watch sync (COROS now, Polar next)

The **Watch** tab connects a swimmer's own watch account and pulls their swims into
the platform: date, distance, time, average heart rate. Free stack only — no fee,
no company account, no card.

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
| Polar AccessLink is self-service and free | Polar docs: "Any registered Polar Flow user can create API client to AccessLink by filling application details at admin.polaraccesslink.com"; OAuth2 at `flow.polar.com/oauth2/authorization`, exercises at `GET /v3/exercises` |

Not verified tonight, because it needs a real watch account: the token exchange
actually returning a token, and the exact shape COROS returns from
`querySportRecords`. The parser below is built on the documented output format and
keeps the raw text on every row so nothing is lost if the format shifts.

## Files

- `supabase/migrations/20261222_watch_sync.sql` — tables, RLS, column grants
- `supabase/functions/watch/index.ts` — OAuth start/callback/sync/disconnect + MCP client
- `app.html` — the Watch tab (connect card, connection state, activity list, weekly metres)

## Deploy

```bash
supabase link --project-ref <project-ref>
supabase db push                       # or paste the migration into the SQL editor
supabase secrets set WATCH_APP_URL=https://swimegypt.github.io/swim-online-preview/app.html
supabase functions deploy watch --no-verify-jwt
```

`--no-verify-jwt` is required: the OAuth callback arrives from COROS without a
Supabase token. `/start`, `/sync` and `/disconnect` verify the caller themselves
with `auth.getUser()`, and the callback trusts only a single-use `state` row.

No other secrets are needed. The COROS client registers itself on first use and is
cached in `watch_oauth_clients`; set `COROS_CLIENT_ID_US` / `_EU` / `_CN` only if
you want to pin a pre-registered client.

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

## Known gaps

- The COROS sport code for swimming is not documented in the MCP tool guide. Every
  activity is stored with its `sport_code`; once one real account is connected we
  set the swim codes and filter the list. Until then the tab lists everything that
  came back from the watch.
- No webhook: the app polls on **Sync now** and after connecting. COROS MCP has no
  push notifications (its Partner API does, but that needs a company).
- Polar: same shape, not built yet. It needs a Polar Flow account to create the
  client and a Polar device to test with.

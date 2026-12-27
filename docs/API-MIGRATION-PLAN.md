# Moving the screens onto the API layer, without breaking them

The API layer arrives beside the current screens, not on top of them. Every
screen that talks to a table directly today keeps working exactly as it does;
a screen moves only when its operation exists in the new layer and its own
tests pass against it.

## What the layer is

- **One envelope.** Every operation answers `{ok, data, error}`. A refusal is an
  error with a code (`not_allowed`, `invalid_amount`, `idempotency_key_required`,
  …), never a raw exception the screen has to interpret.
- **One idempotency key per write.** The key is stored with the answer in
  `api_requests`, unique per club, operation and key. A retry returns the first
  answer with `duplicate: true` and writes nothing.
- **One list.** `api_operations()` says which operations exist and whether they
  are implemented, so coverage is a query, not an opinion.

## Order of migration

Chosen by blast radius: money first, then records a parent can see, then
settings.

| # | Screen | Operation | Why here |
|---|---|---|---|
| 1 | Payments (record, refund) | `api_record_payment`, `api_refund_payment` | a retried payment is real money |
| 2 | Subscriptions (create, adjust, pause) | `api_create_subscription`, `api_adjust_subscription` | affects balances and invoices |
| 3 | Attendance (mark, clear day) | `api_mark_attendance` | high volume, safe to retry |
| 4 | Parent portal (messages, invoices) | `api_send_message`, `api_invoice` | what a parent reads |
| 5 | Team and permissions | `api_invite_member`, `api_set_capability` | who can do what |
| 6 | Settings and store | `api_update_settings`, `api_record_sale` | lowest frequency |

## The rule for each move

1. The operation exists with a contract, an idempotency key and tests.
2. The screen calls it behind the same button, and the old table path is removed
   in the same change — not left as a fallback.
3. The screen's own test (or the journey test, when the screen has none) runs
   green before the change merges.
4. A screen that has not moved is not touched. Nothing is migrated "while we are
   in there".

## What is done

**The layer** — fifteen operations behind one envelope and one idempotency key,
listed by `api_operations()`, each with tests: money (payment, refund, expense,
discount, renewal), parent records (message, reply, invoice), settings, store,
attendance (sheet, clear day) and the team (invite, activate, capability).

**The screens that have moved** (old table path removed in the same change):

| Screen | Now calls | Proof |
|---|---|---|
| Attendance — daily sheet and range sheet | `api_mark_attendance` | browser click-through on staging: 3 marks saved, persisted after reload, the same sheet saved three times left 3 rows and one request |
| Payments — record | `api_record_payment` | browser click-through on staging: one payment recorded three times left one row of 750 and one request |
| Payments — refund | `api_refund_payment` | same key twice returned the same refund; an over-refund was refused |
| Parent portal — send a message | `api_send_message` | tests on staging |
| Parent portal — reply | `api_reply_message` | tests on staging |
| Subscriptions — start | `api_create_subscription` | tests on staging |
| Subscriptions — adjust the balance | `api_adjust_subscription` | tests on staging |
| Subscriptions — freeze / resume / cancel | `api_subscription_action` | tests on staging |
| Team — invite a member | `api_invite_member` | tests on staging |
| Team — switch a member on or off | `api_set_member_active` | tests on staging |
| Team — what a role may do | `api_set_capability` | tests on staging |
| Settings — name, slug, locale, timezone, invoice and tax settings | `api_update_settings` | browser click-through on staging: tax 0 → 14 with its label persisted after a reload, repeated saves left one set of requests |
| Store — a sale | `api_record_sale` | tests on staging |

**Still on their tables** (each moves only when its operation exists and its own
tests pass): store (operation exists, screen not moved yet), the member's phone
number on the team screen (no operation yet), swimmer and group screens,
reports and export.

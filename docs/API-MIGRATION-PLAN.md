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

**The layer** — 47 operations behind one envelope and one idempotency key,
listed by `api_operations()`, each with tests: money (payment, refund, expense,
discount, renewal), parent records (message, reply, invoice), settings, store
(sale, product), attendance (sheet, clear day), the team (invite, activate,
capability, phone, invitations, contacts, guardians), the catalogue (branch,
package, group, slot), the swimmer (add, edit, delete, group) and the passport
(time, skill rating).

**No screen writes straight at a table any more.** The data layer holds no
`insert`/`update`/`delete` call at all; the last three helpers that did
(`updateOrg`, `updateSubscription`, `replaceSlots`) had no callers and were
removed.

**The screens that have moved**, each with its own proof before merge:

| Screen | Now calls | Proof |
|---|---|---|
| Attendance — daily and range sheet | `api_mark_attendance` | browser: 3 marks saved, persisted after reload, three saves left 3 rows and one request |
| Payments — record | `api_record_payment` | browser: one payment recorded three times left one row of 750 and one request |
| Payments — refund | `api_refund_payment` | same key twice returned the same refund; an over-refund was refused |
| Payments — expense | `api_record_expense` / `api_delete_expense` | browser: add 140, delete, one audit row with the amount and category |
| Parent portal — message and reply | `api_send_message`, `api_reply_message` | tests on staging |
| Subscriptions — start, adjust, freeze/resume/cancel | `api_create_subscription`, `api_adjust_subscription`, `api_subscription_action` | tests on staging |
| Team — invite, switch on/off, capability | `api_invite_member`, `api_set_member_active`, `api_set_capability` | tests on staging |
| Team — the member's phone | `api_update_member_phone` | browser: number set from the swimmer profile, audited |
| Team — cancel an invitation | `api_delete_invite` | browser: invite removed from the team screen, audited |
| Family — contact and guardian link | `api_save_contact`, `api_add_guardian` | tests on staging |
| Settings — name, slug, locale, timezone, invoice, tax | `api_update_settings` | browser: tax 0 → 14 with its label persisted after a reload |
| Settings — branches and opening hours | `api_update_branch`, `api_set_branch_hours` | browser: a refused week kept the old one |
| Catalogue — packages | `api_add_package`, `api_update_package`, `api_set_active` | browser: 8 sessions/1200 → 10/1400 featured, one featured only, then archived |
| Catalogue — groups and their week | `api_add_group`, `api_update_group`, `api_add_slots`, `api_edit_slot`, `api_delete_slot` | browser: capacity 12 → 14 with a Monday 17:00–18:00 time added in one call |
| Swimmers | `api_add_swimmer`, `api_update_swimmer`, `api_delete_swimmer`, `api_set_swimmer_group` | browser: a swimmer edited end to end |
| Passport — skill rating | `api_add_skill_rating` | browser: 4 stars on backstroke, stamped with the coach |
| Passport — a time | `api_add_mark` | tests on staging (the current passport design has no button for it) |
| Store — a sale | `api_record_sale` | tests on staging |
| Store — products | `api_add_product`, `api_update_product`, `api_set_active` | browser: add 250/10 → edit 275 → archive with `archived_at` |
| Import — families from a sheet | `api_import_preview`, `api_import_families` | browser: preview then import, one key per file |
| Setup wizard — branch, package, group, invite | `api_add_branch`, `api_add_package`, `api_add_group`, `api_invite_member` | browser: the four steps, with a repeated tap leaving one row |

## What is left

Nothing on the table path. What remains is product work, not migration: a way
to enter a time from the passport, and the onboarding work in the queue.

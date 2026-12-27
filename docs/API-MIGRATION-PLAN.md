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

- Envelope, idempotency store, `api_record_payment`, `api_operations()`, and six
  tests: the shape, the duplicate, the different key, the four refusals, a
  refused call writing nothing, and the operation list.

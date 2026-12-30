# EVE Sentry keys and time billing

Charges follow the original usage order for each account, regardless of the letter case of its UUID. If an additional page contains an unpaid interval, later intervals for that account wait until a new scan retries the outstanding interval.

After an account merge, a retired source may replay only previously settled or excluded usage. The original account, usage ID, system, timestamps and duration must match. A settled charge also requires the original grant and idempotency keys. The retired account cannot incur a new charge or create a new exclusion. Reusing a `before_first_price` contribution ID with a different interval or other conflicting identity fields stops processing without advancing the cursor.

An insufficient balance holds the durable cursor at the unpaid page. Cumulative settlement continues for other accounts on that page and scans at most one additional page per run. A restart resets the temporary scan position. Retries after a top-up use the original usage IDs and do not bill settled intervals again. Other errors still stop processing.

The monitor feed waits while pricing has never been configured. Intervals ending at or before the first effective price are recorded as `excluded` with `before_first_price` and the first effective timestamp in the price snapshot. Finalizing or replaying this exclusion checks the client, system ID and name, primary generation, timestamps and duration individually so that separators inside a field cannot mask changes. Later eligible intervals on the same page still earn rewards. This does not backfill historical rewards.

The 2026-10-20 production audit found a billing failure: an outdated unique index blocks remote usage inserts, and per-interval upward rounding inflates accumulated charges. The contract below is not evidence of completed ledger acceptance. See the [read-only audit and repair boundaries](../history/sentry-billing-audit-20261020.md).

Seat owns key creation/rotation, account ownership, hourly prices, and the administrator charging switch. Plaintext is encrypted at rest with a key derived from the server `EVE_TOKEN_KEY` and returned only in the protected list response for the owning account; it is never stored in browser storage, URLs, or logs. The page exposes copy and rotate actions and never rotates automatically.

Keys created before this migration have no recoverable plaintext and require one manual update; updated keys can be copied at any time.

## API

With the Sentry and community modules enabled, SeAT publishes site nicknames for accounts previously issued a Sentry key. The worker runs at startup and one minute after each pass. It sends up to 200 accounts per authenticated `PUT /api/v1/integrations/seat/account-nicknames`, with `{"accounts":[{"account_id":"…","nickname":"…"}]}` and a successful `{"ok":true}` response. An empty nickname clears the previous label. A failed lookup leaves remote names intact and is retried on the next pass. Client activity and the charging switch are independent of this worker.

- `GET/POST /api/v1/sentry/keys`: read or create the current account key.
- `POST /api/v1/sentry/keys/{id}/rotate`: manually update a key, store the encrypted plaintext, and return the full content; the list can return it for later copying.
- `GET/PUT /api/v1/sentry/time-pricing`: administrators read or save alert and monitoring reward prices (Nutshell Coin/hour) and the charging switch.
- `GET /api/v1/sentry/alert-usage` and `GET /api/v1/sentry/alert-consumptions`: read account-level balance, spending, and reward records.
- `GET /api/v1/sentry/monitor-rewards`: reads recent reward intervals and returns `total_minor` and `total_count` for all credited rewards; the list is limited to recent records.

Saving the switch synchronizes `PUT /api/v1/integrations/seat/alert-consumption` on Sentry. A failed remote update prevents the local switch from committing.

SeAT site administrators can open **Sentry Connection Settings** beside the pricing controls in the alert usage panel on `/sentry`.

## Billing rules

The Goose 107 guards were released in backend `v0.1.0-sentry-billing-guard-20261024`. After the administrator resumed v17, live new charges, paused-usage exclusions and cumulative accounting were verified for one account using two systems. A new settlement requires a canonical positive integer `system_id`; settled replays and evidence covered by legacy batches retain their prior behavior. This validates the ID format. Attribution still comes from upstream evidence and does not establish complete coverage of all accounts or client selections. Backlogged usage already settled by the older 106 program during v15 is not automatically refunded or rewritten; see the [release record](../history/sentry-billing-rounding-20261024.md).

Resuming billing uses the latest actual off-to-on transition in the pricing audit. Ordinary price edits do not reset this window. Only intervals wholly within the current enabled window can create new charges. Earlier unsettled, paused, and boundary-crossing intervals are recorded per usage in `sentry_client_usage_exclusions`, including account, raw interval/seconds/system, reason and enabling audit, before the cursor may advance; they are not back-charged. No new exclusions are written while charging is disabled. Missing boundaries, invalid systems, failed audit writes and changed evidence fail without advancing the cursor.

The gate, exclusion evidence and billing decision share the settlement transaction; disabling waits for an in-flight transaction. Identical settled or excluded evidence can replay, but excluded payloads cannot change and become billable. Account merges preserve the first `original_account_id` and include exclusions in the preview fingerprint. A previously reserved but unsettled legacy grant excluded by the window retains its original reservation; it is not automatically released. Production had no such outstanding reservations during this verification. Once exclusions exist, Goose 107 Down and programs that ignore the window or exclusions are unsupported.

From Goose 106, new client usage keeps persistent ceiling credit per account, solar system, frozen price version, and frozen rate. Each interval pays only the increase in the rounded cumulative total: sixty one-second intervals at 2 coins/hour cost 0.04 coins in total. A zero-minor interval still has settled evidence but no zero-value coin entry. Stable raw `usage_id` keys survive page changes and retries; grants, charges, coin entries, and rounding credit commit in one transaction. Insufficient funds or any write failure rolls everything back.

The credit table starts empty. Price changes use separate buckets; historical charges and balances are never recalculated, refunded, or backfilled. Raw evidence fully covered by a legacy settled batch is skipped on replay; partial overlaps are rejected. Explicit account merges transfer and sum credit with merge fingerprint protection; the combined credit offsets future usage rather than issuing an immediate refund. See [migration, verification, and rollback boundaries](../history/sentry-billing-rounding-20261024.md).

New charges read only Sentry's `GET /api/v1/integrations/seat/client-usage`. Each row is a server-confirmed interval between adjacent valid authenticated heartbeats; Seat settles seconds multiplied by the hourly price idempotently. Event counts, deliveries, remote prepaid grants, releases, and refunds are not billing inputs; their compatibility endpoints and historical tables were removed. Seat retains only the atomic ledger reference needed to settle each interval.

Monitoring rewards read `GET /api/v1/integrations/seat/monitor-contributions`. Only the primary node of each system contributes valid online time. Multiple alert systems are metered independently and merged into the account-level coin ledger.

Service tokens remain server-side only and never enter the browser or documentation. The current production origin is `https://seat.glorynavy.com`. Update `SENTRY_INTEGRATION_URL` when changing domains so service POST requests do not pass through the legacy redirect.

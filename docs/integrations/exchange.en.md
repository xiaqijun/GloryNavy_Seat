# Nutshell Coins and unified redemption

## 12.2.8 Redemption results

A fulfilled redemption names the recipient from a single finished contract in the fulfilled delivery. Missing, multiple or inconsistent receipts suppress the recipient field. Cancellation and coin ledger events retain their existing meaning.

## 12.2.7 Contract status and refunds

Only a positive contract ID with explicit deletion, cancellation or rejection counts as retired. Failed, reversed and unknown states block individual and merged handoffs, withdrawal refunds and cancellation refunds. A missing cached contract retains its recorded evidence and prevents a permanent claim on a replacement until resolved. Existing claims remain in place.

## 12.2.6 Redemption evidence and contract checks

Batch preparation and completion recheck the original order reference in the local contract cache. Reopening a rejected cancellation also requires clearance. Issuer-side recovery is restricted to an already verified batch contract after the recipient unbinds, with the issuer still bound to the original operator.

A missing delivery row, null or malformed evidence requires investigation. Polling must preserve the discrepancy. It cannot create an empty array to enable handoff or refund. Existing receipts and permanent claims remain intact.

## 12.2.5 Individual handoff

Both the handoff read and the locked start check the order, stored evidence and the recipient’s local contract cache. Active matches, a truncated lookup, uncertain evidence or a merged batch block starting or copying a handoff. A started order may be reopened when the checks are clear. Operators cannot fulfill their own orders. Redemption, cancellation review and refund rules are unchanged.

While a [merged batch](welfare.en.md#batch-lookup) holds an order, reading or starting an individual handoff and approving a separate refund return 409. Lookup failures block these operations. Refusing cancellation and checking real individual evidence remain possible. An issuer belonging to the recipient's account cannot complete a delivery even if the issuer is an administrator using another character.

Approval search uses recipient names. Access checks require an active account and character ID pair. Order and handling timestamps are distinct. Self-withdrawal does not count as a review. Delivery start and verification changes refresh the approval record. Cancelled orders retain their evidence. See [approval consistency](approval.en.md).

[Merged delivery checks](welfare.en.md#duplicate-check) read frozen amounts and conflict flags scoped to the account and order IDs. Preparation and completion recheck individual delivery evidence under the order lock to protect pending or uncertain contracts.

## Direct withdrawal before delivery starts (2026-10-19, Goose 103)

This overrides the old requirement to review every cancellation. The owner may POST `state=withdrawn` to `/api/v1/exchange/rewards/orders/{id}` with current version and UUID request_key. Only pending or previously cancel_requested orders without a dispatch marker or delivery evidence qualify. The command persists cancelled and atomically refunds the entire frozen coins_minor; all units return to stock only when catalog content versions still match. Blank note defaults to the withdrawal label. Owner administrators can withdraw their own unstarted orders, but cannot review their own cancellation. Other accounts cannot withdraw. Replay is idempotent and any ledger, stock or audit error rolls back everything.

Goose 103 records started_at/started_by on the private delivery record and conservatively marks historical contract evidence or batch membership as started; it never issues historical refunds. Lists expose can_withdraw; delivery/handoff expose started, and handoff exposes can_start. Server-side binding, ownership, version, dispatch and current/prior contract evidence are rechecked under transaction locks. Unavailable evidence, missing prior live evidence or live contracts block withdrawal. Started orders retain the existing owner cancellation request and independent administrator review with explicit in-game non-delivery confirmation.

GET handoff remains read-only. Before creating a game contract, a different current administrator POSTs `{version}` to the same handoff URL to start delivery. Replays retain the first operator/time. The UI then exposes recipient, amount and reference copy controls; list references must not bypass the start step. The host injects exchange.StartSettlementTx into welfare.ExchangeSettlementStartTx. Batch creation locks and marks every exchange order in the batch transaction, sharing the wallet/order fence with withdrawal. A cancelled or cancellation-requested order cannot begin new dispatch; existing batches retain their checking behavior and permanent claims. This does not create or complete game contracts.

Back up and deploy matching backend, workers and frontend with Goose/River migrations. Goose 103 Down refuses started records or withdrawal audits. Do not run old code that ignores this fence. Unsynced game state cannot be inferred by migration; staff must start delivery before creating a contract. No new capability, scope or setting is introduced.

## Multiple packs of one reward (2026-10-19, released)

The confirmation dialog accepts a pack count, defaulting to one. This is not a multi-product cart. Optional claim `units` is an integer from 1 to 1,000,000; omission means one. The server rechecks stock, balance and quote versions. Total coin cost is the already rounded-up per-pack minor-unit price multiplied by units. Items, fitted ships and ISK are expanded into an immutable order snapshot; valuation is multiplied too. Each redemption remains one order, one settlement reference and one delivery contract.

Goose 102 adds private order `units`, defaulting existing records to one without changing their content or amounts. Order `quantity` is the representative item quantity times units; `units` is pack count; `content`, `isk_value` and `coins_minor` are order totals. Lists, approval details and result mail include pack count. Contract handoff uses total ISK. Catalog per-pack limits remain unchanged; expanded snapshots allow up to 10^9 of each contract item and at most 9,007,199,254,740,991 integer minor units for API amounts. Excess totals reject the entire request.

Existing binding/account/settings/reward lock order, object permissions and atomic order/stock/ledger/delivery writes remain intact. Quantity participates in idempotency; omitted and explicit one retain the legacy fingerprint. Cancellation requests reserve everything until an administrator approves; approval refunds the original total and restores all packs only when catalog content versions match. Account merging carries units with the original order. Approval only projects source data and aggregate settlement consumes the expanded snapshot.

Back up first, run Goose/River migrations and deploy matching API, worker and frontend. Once multi-pack orders exist, do not roll back to code that refunds one stock unit or ignores totals; Goose 102 Down rejects those records. Prefer a forward fix and never overwrite business data with an old backup. No new permission, ESI scope or configuration is introduced. Real in-game multi-pack delivery remains to be verified; simulated tests are not live fulfillment evidence.


## Short contract settlement references (2026-10-18, Goose 94)

New records use `TYPE-YYYYMMDD-sequence`, for example `BATCH-20261018-000001`. EX, SRP, PVP, WF and BATCH share one non-cycling database bigint sequence; dates use UTC creation time. The sequence has at least six decimal digits and grows without truncation, giving a maximum reference length of 34 within EVE's 50-character title limit. References remain identifiers, not authorization: recipient, issuer, amounts, items and global contract claims retain their existing checks.

The migration changes only new generation, preserving existing records, numeric game contract IDs and UUID/GNV references. Retries, state changes and account merges never renumber records. For historical 51-character BATCH references, the Contract settlement ID field copies the exact first 50 characters accepted by the existing matcher; the complete stored reference remains unchanged. Other formats are not truncated. Goose 94 Down refuses once a short reference is saved; recovery must preserve the migration and sequence. Never reset the sequence or renumber records. The Goose 41/57 UUID formats below describe historical behavior.


Goose 58 adds an exchange-owned foundation for time-based alert consumption, with the frozen price version added in Goose 60, Seat-side administrator price configuration in Goose 62, and the persisted administrator switch in Goose 64. Seat reads server-confirmed authenticated client heartbeat intervals from Sentry and settles seconds against the configured hourly price. Event counts, deliveries, ACKs, grants, releases, and refunds are not billing inputs; the former compatibility endpoints and tables were removed. Monitoring rewards use server-confirmed primary-node contribution intervals and are metered independently per system before being merged into the account coin ledger. The persisted `sentry_alert_pricing.charging_enabled` switch remains the administrator gate.

Deployed in `v0.1.0-contract-whole-isk-20260923` on 2026-09-23: copied payment amounts and matching use whole ISK rounded down; historical contracts paying the exact decimal amount remain compatible. Goose 47 is unchanged. Live-game contract validation remains pending.

2026-09-23 pricing interaction fix: selecting automatic mode immediately refreshes the value preview and applies complete successful quotes. Loading, missing prices and errors retain the current amount. Saving persists mode/value; APIs and the six-hour worker interval are unchanged.

## Release update 2026-09-23: mixed rewards and scheduled pricing (deployed)

The catalog accepts fitted ships, ordinary SDE items, PLEX and ISK in any combination, including cash-only rewards. PLEX is an ordinary inventory item. Site coins remain separate growth-policy rewards. Optional `content.isk_minor` stores hundredths of ISK (default zero). Cash-only cover `type_id=0` is a UI sentinel, not an EVE type.

New rewards default to automatic pricing: raw Jita 4-4 midpoint totals plus face-value ISK, without the appraisal tool discount; round the complete bundle up once to whole ISK. Administrators select automatic/manual in catalog listing settings; editing the value selects manual. Existing catalog entries retain manual prices during migration.

Goose 47 stores mode, revision, next execution, status and quote timestamps in `exchange_reward_pricing`. The shared River exchange scanner dispatches up to 25 due rewards per minute. Each executes every six hours from its previous attempt, with the schedule surviving restarts. Missing/failed quotes preserve the previous price and record the failure until the next cycle. Content edits reschedule immediately; manual mode, archived content and concurrent changes fence late results. Network calls stay outside write transactions. Existing order reward/cash/price snapshots never change.

Exchange and growth fulfillment share exact item multiset matching plus `price=0` and `reward=frozen ISK amount rounded down to whole ISK` (zero without cash); previously issued contracts paying the original exact decimal amount remain compatible. New ISK reward configurations must be zero or at least 1 ISK. Incoming prices cannot be netted against outgoing rewards. Cash-only contracts still require complete empty item evidence. Recipient, exact reference, finished acceptance, authorization, ownership, unique claims and cancellation review remain unchanged. Contract handoff copies integer ISK while catalog and order snapshots retain hundredths.

Apply Goose 47 and deploy frontend/backend/workers together. Cancel unfinished `exchange.reward-price.v1` jobs before reverting. After cash snapshots exist, do not revert to code that drops ISK; Down rejects relevant records. Administrators create contracts in game. Real mixed/cash delivery remains pending FUL-01 validation; fixtures are not live-game proof.

> Status index (2026-09-23): this business capability is deployed; remaining extensions and live verification gaps are tracked in the [backlog](../backlog.md). See [current project status](../project-status.md) for versions. Dated/Goose introduction notes describe their historical stage, not today’s release state. Apply current repository migrations, not only the initial module version.

## Approval center integration (deployed)

Review, cancellation review, fulfillment and exceptions are centralized in the optional approval module. Source pages retain personal records and configuration. Original authorization, versions, idempotency, audits and automatic contract checks remain authoritative. Self-review, including exchange cancellation, is rejected by the original service. No duplicate records or ledgers are created; disabled-center configurations retain compatibility entry points. See the [approval center guide](approval.en.md).

2026-09-21 deployed as `v0.1.0-unified-fulfillment-20260921`: MatchRewardDelivery shares frozen physical reward multiset comparison with growth welfare through host injection. Exchange pricing, permissions, coin reservation/refund, order states and references are unchanged. Growth coin awards use WelfareGrantTx in the welfare completion transaction. See [welfare](welfare.en.md).

2026-09-21 released (Goose 41): Automatic contract settlement references use `TYPE-YYYYMMDD-UPPERCASE UUID v4`: EX for redemptions, SRP for corporation reimbursements, PVP for PVP reimbursements. The date is the UTC date when the order/case is created. The database generates and persists the value; UI copying and exact matching use the saved reference. Retries, state/configuration changes and account merges never regenerate it. Existing GNV-EX numeric/UUID and GNV-WF numeric references are preserved. Other welfare kinds reserve WF but gain no automatic delivery behavior. Numeric ESI IDs, purchase contract IDs and primary keys are unchanged. Apply Goose 41 and deploy frontend/backend together. Once dated references exist, old matching code and Down are unsafe. Deployed to production as `v0.1.0-contract-reference-20260921`.

2026-09-20, local UI update: reward-library coin value, PAP ratio/mode and reward value/stock/listing settings use shared dialogs with fixed headers and footers and scrollable content. Valuation, manual overrides, retries and existing idempotency behavior remain unchanged; pending submissions prevent dismissal. No changes to permissions, APIs, stock, coin accounting or contract verification, and no new migration. See the [exchange UI notes](../ui/exchange.md).

The compact administrator Contract information dialog contains the recipient, Contract settlement ID and any frozen ISK payment, each separately copyable. GET /api/v1/exchange/rewards/orders/{id}/handoff is read-only, checks current administrator status and returns the saved recipient, reference and state without expanding items or resolving static names. From Goose 40, new orders use GNV-EX-<uppercase random UUID v4>, generated and uniquely constrained in the database and persisted permanently. Existing orders retain their original GNV-EX-<order ID> reference; paste only this value into the game contract description. It is distinct from the actual numeric ESI contract ID. Order data, automatic matching and reward verification are unchanged. Non-pending orders show a warning against creating a delivery contract. Requires Goose 40; no new scope.

Redemption confirmation and cancellation review use compact dialogs. Redemption shows the reward, reserved coins and recipient selector; cancellation requests and reviews require notes. Approval shows the coin refund and retains the verification note and undelivered confirmation. Pending submissions prevent dismissal and duplicate actions; failures preserve input for retry. APIs, review and refund transactions are unchanged; no new migration.

## Automatic contract delivery and cancellation requests (2026-09-20, local)

Submitted orders can only request cancellation (cancel_requested); coins and stock remain reserved. Current site administrators reject back to pending or approve cancellation after personally verifying no delivery and a cancelled/absent game contract, with undelivered_confirmed=true. Approval atomically refunds, restores stock only for the matching catalog version, and audits. Replays do not refund twice. Fulfilled orders are terminal. Manual fulfillment is removed from UI and API.

Administrators use the order list, recipient and saved reward contents to create an item exchange contract with zero price and the frozen ISK reward, if any **in game**, from a character bound to a current site administrator. Copy the displayed contract settlement ID; use exactly that reference, one order per contract. ESI does not create contracts. Verification reads the recipient's authorised personal contract cache; their valid binding and existing contract synchronization are required. No new scope or corporation-data access is granted.

Shared River scans every minute (up to 100 due orders), retaining a per-order five-minute retry clock. Actual observation also depends on official ESI cache times and existing sync queues. Checks require exact reference, creation after ordering, trusted issuer, correct assignee, an explicitly zero price, and an exact multiset of all items from the saved fitting/reward snapshot. Requested items, BPCs, incomplete details and quantity differences fail closed. An omitted reward is treated as zero only for cash-free snapshots; cash-bearing rewards require exact amount evidence. Missing price is not assumed to be zero. Live mixed/cash contract evidence remains pending FUL-01. Only finished with the correct acceptor and valid completion time fulfills, without a second debit. Outstanding means awaiting acceptance; exceptions show a reason and contract IDs. Correct the game contract and wait for synchronization; no force-complete bypass exists.

Multiple live contracts are ambiguous. Cancelled/deleted/rejected/failed/reversed contracts do not count as delivery. Missing previously observed live evidence remains reserved and prevents refund. Cancellation rechecks the cache under the order lock and refuses live/completed evidence. No match is not proof of no game delivery; human verification is still required. Identity/account locks, version checks, transactional evidence and audit prevent double settlement. No ESI network calls hold write transactions. A shared EVE claim service prevents reuse across exchange and welfare.

Goose 38 adds cancel_requested; 39 adds exchange_deliveries (order-owned evidence and clock) and eve_delivery_claims (cross-module contract reservations), backfilling existing welfare claims. Existing exchange account merge moves the parent order and retains attached evidence and original ownership/audit. Stop API, back up database/config, run npm run db:migrate for Goose and River, then start matching frontend/backend. Before rollback, stop scheduling and cancel active exchange.delivery-scan.v1 / exchange.delivery-check.v1 jobs. Outstanding cancellation requests or claimed exchange evidence prevent Down. Do not run old direct-refund/manual-fulfillment code.

Order responses add reference, can_request_cancel and delivery {status, contracts, checked_at}. POST /rewards/orders/{id} accepts cancel_requested (owner), pending (admin rejection) or cancelled (admin approval requiring undelivered_confirmed=true), with current version, UUID request_key and note. fulfilled is rejected. Blocking delivery returns 409 delivery_pending. UI polling is every 30 seconds; Refresh only reloads local records.


Deployed to production on 2026-09-20 in `v0.1.0-reward-library-20260920` (Goose 37). Sections marked local retain their historical context; see [release verification](../project-status.md) and [deployment](../deployment.md) for current status and recovery boundaries.

## Jita reward valuation (2026-09-20, local)

The library loads GET /api/v1/exchange/rewards/{id}/valuation?version=<offer version> for current site administrators. It prices the saved reward snapshot: each hull and all fitting items (cargo, drones and explicitly quantified ammunition) multiplied by fitting count, plus extra items, aggregated by type ID. charge_id is a loaded ammunition type, not a quantity; EFT imports require ammunition quantities in cargo. Later fitting-library edits and client-supplied item lists are not used.

The host injects market.EstimateItems. Raw Totals.Mid uses the Jita 4-4 highest buy and lowest sell average, without the appraisal tool's ratio. Shared ESI caching and limits apply; no network work holds a business write transaction. Current administrator access, availability and offer version are checked before and after pricing. Any missing side returns complete=false and isk_value=0 as an unusable placeholder; the UI does not autofill it, but an administrator can enter a valid value manually. Complete totals round up once to whole ISK, capped at 10^12 ISK. The response includes oldest quote observation time and missing type count.

This read-only preview does not change offers. Administrators save the reviewed value, stock and listing status through the existing versioned /rewards/items API. The field is named Value with an ISK unit. Automatic valuation supplies the default reference; administrators may override it using the existing manual-value API, including when market quotes are missing. Reappraisal replaces the input only on complete success; failure preserves manual input. Manual prices remain fixed; automatic mode refreshes complete quotes every six hours. Existing orders retain their prices. Requires market and its pricing service. The local extension uses Goose 47 and a pricing worker; see the release and rollback notes above.

## Configuration placement (2026-09-20, local)

The exchange page only contains listed rewards, redemption, order handling and the coin journal. All reward contents, valuations, stock, listing status, PAP conversion rates/mode and coin value are configured at /rewards. GET /api/v1/exchange/rewards accepts scope=listed|all: listed filters enabled, non-archived rewards before pagination for every viewer, including administrators. All includes unlisted offers only for current site administrators; ordinary members retain the listed-only filter. Omission preserves legacy behavior; unknown values return 400. No migration or changes to version checks, idempotency or historical snapshots. Not deployed to production.

## Shared physical reward library (2026-09-20)

Site administrators manage /rewards under Benefits & Exchange; the growth editor also links to it. Library entries contain fitted ships and SDE items only, never currency. Each pack allows up to 10 fittings (1–100 ships each) and 30 item types (1–1,000,000 units each), with a name up to 100 characters. The host injects authorized fittings.LibraryRead; names, corporation, fitting version and complete fitting payload are server-owned. Items must exist in the local SDE. Library management/listing and item lookup require the current site administrator flag.

Exchange owns definitions using stable exchange_rewards IDs. New entries are unlisted with zero stock. Administrators configure ISK value, stock and listing status using Redemption settings on the library card; members retain the existing coin reservation and automatic contract-verification flow. Publishing a fitting pack deliberately exposes that reward content to the existing site-wide shop audience, without granting access to other corporation fittings.

Every definition edit increments its content version, unlists the offer and resets available stock. Archive also prevents new purchases and welfare references. Existing orders retain their original name, full contents, content version, price and recipient. Cancellation refunds the original reserved coins; stock returns only when the current definition has the same content version. Old-pack cancellations cannot replenish a new pack. Version checks, transactional audit, idempotency, balance and oversell protections remain. Physical delivery remains manual in-game.

Growth projects still select a corporation fitting as their training target. Physical rewards now select the library; Nutshell Coins are configured separately, including coin-only awards. reward_id/reward_version are checked server-side for current version, availability and matching fitting corporation, then a full snapshot is pinned in the policy. Later library changes do not silently alter the policy or existing applications; administrators explicitly select/save a new version. Archiving a library entry does not revoke existing welfare commitments. Legacy inline policies still apply; editing physical content requires choosing a library entry, without rewriting historical cases.

Goose 37 adds name/content/catalog_version/archived to rewards and reward_name/reward_content/catalog_version to orders. Existing offers become single-item library entries in place; historical orders are backfilled from their own type and quantity. IDs, prices, stock, states and balances are retained. No automatic fulfillment or coin grants. Account merge still uses the existing order participant; the library is site configuration. After creating composite rewards, do not roll back to code that ignores snapshots or run Down. No additional ESI scopes, network fetches, queues or environment variables.

GET /api/v1/exchange/catalog?after=<id> returns items/next_cursor, 50 per page. POST takes id, version, name, archived, content and UUID request_key with CSRF, returning id; archiving preserves existing contents. Request bodies are limited to 256 KiB. POST /rewards/items manages listing; legacy single-item creation also creates a library entry, while the new UI selects from the library. See [OpenAPI](../../api/openapi.yaml).

Stop the local API, back up database/configuration, run npm run db:migrate and restart matching frontend/backend. Keep exchange enabled to configure the library. Existing accepted welfare snapshots remain independent of library UI availability. Earlier sections below describe the previous reward source.


2026-09-19: growth delivery completion also uses WelfareGrantTx to credit configured coins. It shares the welfare_grant source with direct grants, keyed by globally unique case IDs. Coin amounts are independent of approved ISK. Case completion, entitlement, ledger and audit are atomic and replay-safe; policy edits do not change existing snapshots. See [welfare](welfare.en.md).

2026-09-19 bilingual data update: business requests send `Accept-Language: zh-CN|en`; the server selects presentation language in request context and returns `Content-Language` and `Vary: Accept-Language`, retaining private-response `no-store`. Local SDE type/system names prefer the requested language, with the other language, existing type-name cache or ID as fallback. Generated contract summaries and registered server messages follow the locale. Player names/notes/descriptions, business IDs, permissions, prices, content tokens and ESI caches remain unchanged. No new migration, scope or SDE import; local only. See [interface language](../ui/language.en.md).

Goose 31 adds local [welfare grants](welfare.en.md). The fixed source is `welfare_grant`, referenced by its welfare case ID, with amounts in integer hundredths of a coin. The case, source entitlement, ledger and audit commit together and reuse existing balance/history views without reading or changing PAP rates. Replays do not mint twice; a full reversal retains original ledger rows and reduces the original entitlement to zero, potentially creating debt. The ledger service rejects new grants while disabled and retains correction support. The welfare UI requires exchange to be enabled, so restore this dependency before using the page to reverse a grant. Not deployed to production.

Goose 30 [account merge](account-merge.en.md) moves current attribution of coin entitlements, original ledger rows and orders in one transaction, preserving first ownership in `original_account_id`. It does not mint coins, release reservations or change rates; refunds and PAP corrections continue under existing rules. Source administrator status and community profile are not transferred.

2026-09-15, module schema Goose 26. [中文](exchange.zh-CN.md). Independent `exchange` module at `/exchange`. Enabled in production on Goose 29 at 18:06 UTC+8, retaining manual mode, unconfigured rates and an empty reward catalog. Real redemption and in-game delivery await user acceptance; see [project status](../project-status.md).

## Configuration and amounts

Site admins configure PAP coins per point (0.01–1,000,000, two decimals), integer ISK per coin (1–1,000,000,000,000), and SDE rewards with bundle quantity, ISK value, available bundle stock and listing status. Quantity is 1–1,000,000; bundle value 1–1,000,000,000,000; manually set stock 0–1,000,000. Type/quantity are immutable after creation; create a different listing for a different bundle. Rates start at 0/unconfigured, not 1:1. The `pap` (corporation PAP) and `alliance_pap` (alliance PAP) sources have independent rates; alliance PAP supports administrator-run monthly conversion and automatic snapshot deltas; the first character/month observation establishes a baseline. Administrators also select manual (Goose 26 default) or automatic conversion for sources that support it. Manual mode permits PAP issuance without a rate; conversion requires one. Automatic issuance rolls back PAP and coins together if a required rate is missing.

All coin storage and `*_minor` API amounts use integer hundredths. `minor_per_unit=250` means 2.50 coins per PAP. Reward cost is `ceil(bundle ISK * 100 / ISK per coin)` minor units, at least 0.01 coin. A 401 ISK bundle at 100 ISK/coin costs 4.01 coins. ISK is an administrator’s valuation, not an automatic ISK transfer or withdrawal promise.

## Manual and automatic conversion

PAP remains attendance history. Each event/character tracks converted units and its first actual conversion ratio; alts credit their original site-account wallet. Manual mode does not mint on PAP issuance or increases. A current site administrator opens the closed, awarded event, previews pending points and coins, enters a reason, and converts all pending points for that event. Corporation attendance managers alone cannot convert.

Automatic mode converts only newly added PAP. Switching modes never scans or backfills pending history. Admins may manually convert the remainder in either mode. Example: 4 PAP with 2 already converted, then switch to automatic and raise PAP to 5: only the new 1 PAP is automatically converted; 2 remain pending.

First conversion uses the current rate. Later conversions and corrections for the same event and character retain that rate. A quote binds the rate version and wallet snapshots. Stale quotes return 409. In either mode, a corporation PAP reduction consumes pending points first. For example, convert 2 points, raise the score to 4 in manual mode and reduce it to 3. The wallet keeps 2 converted points and 1 point remains pending. Reducing the score to 1 reverses the coins for just 1 point. Revocation reverses all converted points for the event. Journals and any debt remain. Alliance PAP continues to use monthly snapshot changes, reversing decreases up to the number of converted units.

Legacy PAP and zero-rate placeholders are eligible for explicit manual conversion, never automatic historical backfill. Disabling exchange blocks additional credits but preserves reductions on existing awards. Re-enabling does not scan history. Manual conversion uses event, sorted account and source locks; converted units, coin journal and administrator audit commit atomically. Concurrent/replayed requests cannot pay twice, and the PAP statistics stay unchanged.

`POST /api/v1/exchange/sources` accepts `mode=manual|automatic`; omission preserves the stored mode for older clients. The `alliance_pap` source supports both modes; the first character/month snapshot does not automatically backfill coins. `GET /api/v1/attendance/events/{id}/conversion` returns a current-admin-only quote (`token`, `mode`, `points`, `converted`, `pending`, `coins_minor`, `unit_scale`, `characters`). Alliance uses the analogous `GET/POST /api/v1/attendance/alliance-pap/conversion` endpoint and reports PAP values in hundredths with `unit_scale=100`; the UI formats them as PAP. POST the same path with event or snapshot `version`, UUID `request_key`, quote `token`, and `reason`. Clients cannot supply arbitrary points, accounts or amounts. Session, CSRF, current admin and object policy remain enforced.

## Rewards and journal

An application claims one bundle for a currently bound character owned by the requester. Coins belong to the site account; changing main character or unlinking never transfers old currency/orders. Available coins equal effective source credits minus pending reservations and fulfilled spending, and equal the sum of all account journal deltas.

A transaction checks quote versions, ownership, listing, stock and funds, then writes the pending order, negative reservation journal entry and stock deduction. Administrators create contracts in EVE; verified completion marks fulfilled without another debit. Owners request cancellation; administrator approval after delivery checks restores coins and stock atomically. `fulfilled` and `cancelled` are terminal. Fulfilled refunds are not implemented. Item, bundle quantity, recipient, valuation and coin price are immutable order snapshots. Repricing or delisting leaves existing orders intact. Stock is unreserved bundles and may increase on cancellation. No ESI asset movement, delivery-contract creation or payment is performed.

## Boundaries and API

The host enforces session, profile and CSRF gates. `exchange.self` is only the entry capability; member endpoints check ownership. Rate/item configuration, SDE configuration search, fulfillment and all-order reads check the current site administrator. Corporation attendance, EVE roles and access.manage do not substitute; no assignable exchange-management capability is exposed.

The host registers `pap` and `alliance_pap` as independent sources. Unknown sources are rejected; there is no browser arbitrary-credit API. Attendance sends entitlement snapshots via a transaction-scoped injected business callback without importing exchange’s private store. Future sources need stable entitlement references, previous/new units, immutable account attribution, atomic correction semantics, explicit host registration and migrated rate configuration. This is not runtime script loading.

Private tables: `exchange_shop_settings`, `exchange_rewards`, `exchange_redemptions`, `exchange_shop_audit`, `exchange_source_rates`, `exchange_source_awards`, `exchange_coin_ledger`. PAP locks the event and sorted PAP accounts, then sorted coin accounts and source rate/entitlements. Claims lock current identity binding, coin account, valuation settings and reward. Decisions lock coin account/order, then reward for cancellation. No network calls occur inside write transactions. Audit/idempotency and business changes commit together.

Routes under `/api/v1/exchange`, detailed in [OpenAPI](../../api/openapi.yaml):

- `GET /context`: own recipients and registered source ratios.
- `POST /sources`: administrator source ratio; id, minor_per_unit, version and UUID request_key.
- `GET /wallet?before=`: own credit/adjustment, reservation and refund journal, 30 rows descending.
- `GET /rewards?after=`: own balance and listings, 30 rewards ascending; admins see disabled listings.
- `POST /rewards/rate`, `POST /rewards/items`: valuation and reward configuration.
- `GET /rewards/types?q=`: active local SDE ID/name substring search, 2–80 characters, at most 30 results; no ESI.
- `POST /rewards/claim`: own current recipient, one reward, current quote versions and key.
- `GET /rewards/orders?scope=mine|all&before=`: own/default or site-admin all orders, 30 descending.
- `POST /rewards/orders/{id}`: cancellation request/review, version, note and key.

Writes require CSRF, UUID idempotency and versions. Identical retries succeed; changed bodies or stale versions conflict (409). `insufficient_coins` means insufficient available currency, `reward_unavailable` means unconfigured/disabled/out of stock, and unauthorized objects return 404. Retry ambiguous network outcomes with identical key/body; close stale quote forms, refresh and reconfirm. Currency is not filtered by PAP report dates.

Stop the local API, back up database/configuration, run `npm run db:migrate` for current local Goose 47 plus River, add `exchange` to MODULES with identity/eve/access and attendance for the PAP source, and restart matching code. No test rewards or historical credits are created; no new scopes are needed. Contract checks add River jobs and reuse existing ESI synchronization. If SDE search is empty, follow the [SDE guide](sde-names.en.md). See [project status](../project-status.md) for actual verification. Retain journal/orders/entitlements during rollback; disabling a module does not mean running database Down.

Site administrators may pass `member=<site-account UUID>` to GET /wallet and GET /rewards for read-only member wallet access. Each request checks the current administrator and an active target binding. Other users receive 404 for foreign targets. Writes never accept a target account or delegate spending.

Stop old API/workers before Goose 40 and start matching code after migration; do not mix versions. Once random references exist, do not roll back to code deriving references from numeric IDs. Down also refuses to remove random references. Account merges, retries and state changes retain the saved ID. It is a correlation reference, not a replacement for authorization or delivery evidence.
# Cancellation review reversion (deployed 2026-10-30)

An administrator can reopen a wrongly rejected cancellation request before delivery begins, with a reason. The operation preserves balance, stock and audit history; refunded orders cannot be reverted. Ordinary redemptions do not require approval.

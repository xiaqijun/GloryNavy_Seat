# Corporation welfare

## 12.2.8 Personal batch results

Personal requests may include `batches[].contract_recipient_id` as a decimal string. The service omits it unless the batch evidence agrees and the recipient remains bound to the account. New unchecked batches report `waiting_contract` without `contract_check`. Pending batches with an observed contract and inconclusive progress report `contract_failed`. Existing claims and evidence are retained.

## 12.2.7 Original contract and recipient

Only explicit deletion, cancellation or rejection retires the original contract. A failed, reversed or unknown status preserves the evidence and claim. A different contract with the same reference cannot settle the batch while the original remains unresolved.

An unpinned batch follows the current main character. A missing or changing main must not pair an old character ID with a new name. A verified recipient stays tied to the original contract even after the main changes. A recipient may only view their own batch.

## 12.2.6 Single payment and batch checks

Batch creation and completion check the local contract cache against the original account, recipient, application time, exact reference and registered aliases. Live, finished, uncertain or truncated results and failed lookups block settlement. Recovery of a verified, pinned contract after unbinding uses issuer evidence without querying the former recipient’s private contracts.

Only cancelled, deleted and rejected conclusively retire a single payment. Failed and reversed do not establish nonpayment. A linked receipt stays intact and cannot be replaced automatically. The main status remains contract_unavailable. The optional read-only detail.payment_contract_status reports contract_deleted, contract_cancelled or contract_rejected only when the original contract is verified. Missing, older or inconsistent evidence cannot establish retirement. The additional status never authorizes reissue.

## 12.2.5 Reopening and prior contracts

Before reopening a rejection or reversing an approved cancellation, check competing hull and capital applications, purchase contracts and previously used entitlements under the welfare lock. A conflict preserves the original state.

Reapproval rechecks linked and candidate contracts from all previous approval reversals. Reversing an approved cancellation also checks its stored candidates. Missing title matches require a lookup using the saved owner and contract ID. Unreadable, unknown, outstanding or completed payments block the transition. Each known ID is checked once per request.

## 12.2.4 Delivery recovery

If the issuer of a previously verified contract loses access or cannot be identified, retain the original contract and recipient. The entries request an issuer check instead of reporting that the recipient can accept. An unverified issuer on first observation cannot pin a recipient.

- A verified single-recipient batch retains its original contract and recipient across missing or truncated results, incomplete items and competing contracts. Ambiguous results preserve only a previously verified ID. A replacement requires positive evidence that the original is no longer valid. Progress updates and final settlement recheck the original ID, recipient, issue time, title and terminal status inside their transactions. Legacy multi-character snapshots keep their existing policy.
- Administrators can use `POST /api/v1/welfare/settlements/{id}/retry` only with the expected number of entries and no entry in progress. Only failed entries with fewer than three attempts are requeued. Completed batches return success without changes. Other ineligible or empty retries return 409 without advancing the version.
- Single-case delivery still checks identity, reservation and contract evidence. While awaiting acceptance, a change to `checked_at` alone preserves the stored observation time and creates no new version or audit. Changes to the contract or status remain auditable. Historical evidence and permanent reservations remain intact.

<a id="batch-lookup"></a>
## 12.2.3 Batch resolution and verification

Site administrators can query `GET /api/v1/welfare/settlements`. Without parameters it returns the latest 100 batches. An exact search returns `data.resolved=true` and `data.items`, including an empty array for no matches. An error, missing marker or incomplete response must not enable standalone delivery.

- Pass up to 100 repeated `source=welfare:123&source=exchange:123` parameters. Each source and positive ID pair is matched independently. Active items take priority over completed history. Unnumbered per-item runs and released attempts are excluded. Each matched batch includes all its items once, without contract candidates.
- Alternatively pass a single complete `reference=BATCH-20261227-000001`. A previous reference requires an audit row for the same batch and its current replacement. Mixed, unknown or invalid parameters return 400. Non-administrators cannot access this endpoint.
- Administrators cannot prepare their own batch. An order in a merged batch cannot be cancelled separately. A cancellation request can still be submitted or refused. Completed batches ignore stale acceptance messages.
- For bound recipients the transaction rechecks both identities, every accepted title, the contract fingerprint, direction, payment and items. Eleven matches for one title reach the search cap and block settlement. Changed evidence cannot claim a contract or finish an order. Recovery for unbound recipients retains its existing checks.

Approval access is corporation-specific. Compensation-only officers handle `srp` and `solo` cases. Direct grants are excluded. Details require current management and membership checks. Cancellation and reversal retain the original audit. Closed cases do not match obsolete waiting-contract filters. See [approval consistency](approval.en.md).

<a id="duplicate-check"></a>
## 12.2 Duplicate checks for merged deliveries

Administrator batch creation, replay and detail reads check the current recipient's personal contract cache. A previous sole recipient is also checked after a main character change if access remains valid. No ESI refresh runs. Candidates are private to the administrator detail response.

- Active contracts bearing the batch reference or a recorded alias take priority. Existing delivery, pending acceptance and conflicting references block the copy controls.
- Starting at the earliest source application, compare item exchanges assigned to the recipient with zero price. Exclude retired contracts, wrong acceptors and contracts already claimed by a delivery. Search the total and individual amounts using exact, floored and rounded ISK. Individual matches start at the corresponding application date. Item-only batches compare the complete outgoing item types and quantities.
- The optional `duplicate_check` reports `clear`, `suspected`, `incomplete` or `source_conflict`. Inspect up to 100 matching contracts per character and show at most five, flagging truncation. Missing authorization, stale data and incomplete evidence cannot establish a clean result.
- Check receipt and payment in the game before continuing. A lead never links a contract or settles an application. The [original checks](#merged-contract-checks) still apply. Rounding alone does not verify payment.

Batch preparation and completion reject conflicting individual welfare or exchange evidence transactionally. Replaying the same completed contract stays idempotent. Existing claims are retained. The site cannot prevent manual payments made in the game.

## Merged contract checks

When neither the reference nor its audited aliases match a contract in the recipient’s personal cache, the batch list, detail and member links retain `waiting_contract`. The optional `contract_check` indicates the latest check.

- `not_found` means a full sync under the current grant succeeded after batch creation within the last two hours. No match was found. This does not prove nonpayment or justify issuing another contract.
- `sync_pending` covers an incomplete first sync, pagination or a rate limit delay.
- `sync_error` covers a failed sync, a stale snapshot or an error reading sync health.
- `reauthorize` means the recipient needs to renew EVE access or grant personal contract access.

The issuer’s authorization does not determine this diagnostic. Verified contracts still use the original checks, including `awaiting_acceptance`. Legacy rows gain a diagnostic on the next eligible check. No migration, change to settlement amounts or new payment is required.

## Recovering legacy item-by-item settlement

This applies only to historical batches without a merged settlement reference. Waiting for a game contract resets consecutive failures. Three consecutive verification failures still exhaust retries. Previously stranded pending items can be checked again, even at the old limit. Interrupted processing becomes reclaimable after five minutes. Only the current batch version may publish the result.

Batches with a merged reference keep their existing settlement transaction. No migration, renumbering, bulk reset or contract reissue is required. Check the original contracts, permanent claims and old batch states before rollout. Stop old workers before switching versions.

## Personal records in the request centre

`GET /api/v1/welfare/requests` requires a session and `welfare.self`. It lists the caller’s welfare and loss applications across corporations, excluding administrative `grant` records. Administrators and reviewers also see only their own applications. Pages contain up to 50 cases in descending ID order. Omit `before` initially. Pass each non-empty `data.next_cursor` as the next `before` until the cursor is empty.

- `items` contains the current page. `history` contains only those cases’ events, newest first. Each event includes `case_id`, `action`, `note`, `mine` and `created_at`. An `apply` event uses the original submitted description if available, falling back to its own note. Supplements have separate entries. History excludes full audit snapshots, reviewer IDs and idempotency keys.
- Each page uses one read-only transaction. Events include `state` and `payment_status` when present in the snapshot. Consecutive `delivery_check` events for a case retain the first observation and any change to the case status, payment status, contract ID or contract status. Manual actions and review reversals are always retained. The underlying audit stays intact.
- The dashboard can send `summary=1` to read only direct withdrawal events (`cancel`) in `history`, distinguishing them from reviewed cancellations. This skips audit snapshots, preserves cases, batch links and pagination, and works with `before`. Omit `summary` for the full timeline. Duplicate or unknown parameters and other summary values return 400.
- Only the first page supplies `batches` for the caller’s settlement references. Subsequent pages return an empty array. Join welfare and redemption orders on `source` and original `id`. Each original record prefers its active batch, skips exhausted failures and retains a completed reference for history. Group claims by `reference` and read the delivery state from `status`. Reading this endpoint does not start fulfillment.
- Constructing a capital subsidy case from a purchase contract preserves the submitted `description`. Even administrators cannot approve, reject, request more information on or send their own applications to legacy alliance review (`external`). Applicants can still supplement or withdraw their cases when the state permits.

The administrator list `GET /api/v1/welfare/settlements` resolves distinct batch account IDs in one lookup. Each row's `applicant` contains the account nickname or an empty string when unavailable. The batch detail retains `recipient_names` for contract verification.

## Purchase evidence display (2026-10-19)

Capital personal and approval details render the saved `detail.purchase` contract and item snapshot: status, title, parties, price, issued/completed/checked times and all item quantities. Reviews expand it by default. `checked_at` is labeled as the evidence check time, never live synchronization. Existing server localization supplies item names with ID fallbacks. Missing historical snapshots are explicit; no current member contracts are fetched or substituted. Frozen evidence and review permissions remain unchanged. Frontend only; no new API, permission or migration.

## Capital purchase contract selection (2026-10-19)

Applications now select a contract for the caller's bound character in the selected corporation instead of typing an ID. The existing protected `/api/v1/eve/contracts/character/{id}` endpoint uses `type=item_exchange&status=finished`, `q` search and `before` pagination. Candidates must be personal purchases accepted by that character with a positive price and zero reward; other members and corporation-owned caches are not queried. A corporation selling to this personal buyer is included: `for_corporation` describes the issuer acting for its corporation, per the [official ESI schema](https://esi.evetech.net/meta/openapi.json). A batch scans at most five raw pages, stopping once it has at least 25 candidates or reaches the end. The last raw cursor is preserved for further loading; failure on a later page fails the whole batch and allows retry. Existing ID/title/item/party search semantics remain. Changing character or search clears the selection. Selecting a contract still calls capital/check and commands still submits only contract_id in detail; ship, entitlement and transactional verification are unchanged. Filtering and pagination do not change permissions or storage. `capital/check` adds an optional `reason` on `contract_invalid`: `ship_missing`, `ship_type` or `items_pending`, only after identifying the caller's personal purchase. Absent or unknown reasons use the generic message. Commands preserve existing error identity and all validation. No migration; deploy this frontend and backend together. Old clients ignore the field and old servers remain compatible with generic feedback.

## Capital subsidy preview and compact details (2026-10-19)

Protected GET `/api/v1/welfare/capital/check` accepts `corporation_id`, `kind` (supercarrier/titan) and optional `contract_id`. It checks the signed-in account's currently bound characters in the authorized corporation, never an arbitrary target account. Current policy, account-wide historical claims, active/completed applications across corporations and purchase use are checked. States: closed, unbound, claimed, pending, contract_required, contract_invalid, contract_used, ready. An existing application ID is returned only for the caller; another account's contract use exposes neither its record nor identity.

A ready preview contains the verified purchaser, hull, price, completion time, policy version and integer-calculated estimated subsidy. It reuses existing purchase validation and award calculation and writes no application, claim, payment or audit. Missing/invalid cached evidence asks the user to check the completed personal contract, ship class and synchronization. Editing the ID, loading, errors or occupied entitlement disables submission; errors offer retry. Preview is advisory and reserves nothing. Actual application and approval retain transaction checks for identity, policy, fingerprint and duplicates. Applications freeze the policy and later rate edits do not reprice approval.

The list shows claim status and an existing-application shortcut; unapproved amounts are explicitly estimated. Personal and approval-center details share a compact capital summary and submitted/approved/contract-linked/paid progress. Cancelled/rejected states do not imply payment. Purchase evidence and audit history are collapsed; existing fulfillment status and recipient/amount/settlement-ID copying remain. Ordinary capitals stay closed to new applications. Rates, permissions, one-time claims and real-game verification boundaries are unchanged. No migration; deploy frontend/backend together. See [project status](../project-status.md).

## Rolling reimbursement application window (2026-10-19)

This supersedes the fixed earliest-loss timestamp below. A month means 30 × 24 hours. Each corporation and srp/solo policy may set integer `loss_application_days` from 1 to 3650; omitted values, including existing policies, default to 30. Zero/blank does not disable the window. The settings field is “Application window (days)”.

New applications read the current policy inside the existing publication lock and compare trusted KM time against server current time minus N × 24 hours. The exact boundary is eligible; earlier losses return 409 `welfare_loss_expired`. Forged request timestamps cannot override synchronized KM evidence, and administrator manual entries obey the same rule. The UI blocks expired applications, refreshes an open form at expiry and checks again on submission; the server remains authoritative.

Deprecated `loss_occurred_after` remains only for historical JSON compatibility, is ignored for eligibility, and is cleared on settings saves. Effective rule snapshots include the window. Existing applications remain reviewable, amendable and cancellable, even after expiry or a policy change; fresh applications after cancellation use the current window. Calendar-month quotas are separate. No migration; deploy frontend/backend together and fix forward rather than rolling back to a backend that ignores this rule. See [project status](../project-status.md).


## Explicit quota escalation and earliest eligible loss (2026-10-19)

This supersedes automatic daily overages and the weekly hard ceiling below. Apply rate/per-claim cap first. Insufficient monthly remaining capacity always rejects approval. Insufficient weekly capacity requires explicit `loss_quota_consent="monthly"`; otherwise insufficient daily capacity requires `"weekly"`. No consent is needed within all limits. These are cumulative totals, not additional pools. Missing weekly/monthly caps still derive from positive daily ×7/×30; without daily, omitted periods remain unlimited. New approvals consume today only, never future days.

Protected GET `/api/v1/welfare/cases/{id}/loss-quota` requires current scoped reimbursement management access and a non-applicant reviewer of an srp/solo case. It returns `policy_version`, `case_version`, `checked_at`, and `quota` with daily/weekly/monthly usage, other pending reservations, caps and remaining amounts. A read-only consistent snapshot uses the claimant's account, excluding the current application; it does not reserve funds. Approval recomputes under the existing publication lock and checks current scope, versions and exact required consent tier. Missing/wrong consent returns HTTP 409 `welfare_loss_weekly_confirmation` or `welfare_loss_monthly_confirmation`; monthly exhaustion retains `welfare_loss_quota`. The UI reloads quota and clears consent after failure or changes in amount, manual appraisal mode or balances. Successful replay retains the original command fingerprint.

Server-owned `detail.loss_quota_approval` freezes the actual tier (empty within limits), amount and quota review snapshot alongside reviewer, policy version, current-day allocation and audit in one transaction. Existing approval/delivery/cancellation/merge authorization stays intact; no new capability or migration.

This release originally introduced the fixed cutoff `loss_occurred_after`; the rolling application window above now replaces it. The old cutoff no longer gates applications and does not reuse other benefits' `effective_at`.

Deploy frontend/backend together, with Goose 101 unchanged. Historical approvals are not repriced. Once escalation snapshots exist, fix forward rather than running older code that ignores the rules or drops snapshots. For application-window recovery, follow the current section above. Release evidence: [project status](../project-status.md).

## Whole-battle PVP report (2026-10-19)

Layout: compact comparison tables share metric labels, at most two sides per group. Assessed/approved value precedes the report. Ready valuation and application KM details are collapsed initially; abnormal valuation remains expanded, with errors and actions preserved.

PVP (solo) applications with a selected synced loss, personal claim details and approval details show battle time/systems, total KMs/value, and each side's pilots, kills, losses and loss value. All source sides are retained. The seed KM victim's organization marks the claimant's side. Pilots are unique positive character IDs across victims and attackers in the report, excluding NPCs without character IDs. Values are public estimates displayed in M/B/T, with full loss value in the tooltip.

Source: [SCTools Battle Report](https://br.scers.cn/). Links are generated on the fixed host as `https://br.scers.cn/q?mode=expand&km=<killmail_id>`. The server posts only the public KM ID and language to `https://scit.scers.cn:45161/api/public/battle_reports/expand`, then polls `/api/public/battle_reports/jobs/<job_id>` using a validated UUID. No account/session/EVE tokens, arbitrary URLs, redirects, embedded pages or copied site code. Require the seed KM in the result. The compact public projection is display-only and never changes valuation, caps, approval or delivery snapshots. No migration.

Protected GET `/api/v1/welfare/cases/{id}/battle-report` rechecks claim object access and solo kind before cache lookup. GET `/api/v1/welfare/losses/battle-report?corporation_id=…&character_id=…&killmail_id=…` verifies scoped synced victim/corporation evidence first. Response: ready with summary, pending, or unavailable. Failure leaves the original link and retry available without blocking business actions. Outbound limits: 12 seconds/request, 16 MiB, 4 concurrent requests, same-KM/language coalescing, 256 cache entries; ready TTL 15 minutes, failure TTL 1 minute, pending polling at least 3 seconds apart and at most 3 minutes. The page polls pending every 5 seconds. Source grouping and valuations may evolve and are not settlement evidence.

## Automatic reimbursement period caps (2026-10-19)

This supersedes the older daily-only advance rule below. With a positive daily allowance, each missing/zero weekly cap becomes daily × 7 and each missing/zero monthly cap becomes daily × 30, fixed regardless of month length. Positive manual caps are preserved independently. Without a daily allowance, missing period caps remain unlimited. Existing settings work immediately without saving again.

Stored zero/omitted caps retain automatic mode: changing daily updates automatic periods. API policies expose stored settings; loss_quotas exposes effective caps. Approval enforces and freezes the same effective configuration. Daily/weekly overages require the explicit consent above; monthly remains a hard ceiling. Totals include approved amounts and other same-period pending reservations. Beijing calendar days, Monday–Sunday weeks and calendar months remain; ×30 is an amount multiplier, not a rolling 30-day window. Daily/weekly/monthly maxima are 10^14 / 7×10^14 / 3×10^15 ISK hundredths; per-claim limits are unchanged.

Daily is a calculation basis and explicit overage threshold, not an absolute approval ceiling. New approvals no longer create daily advances. Existing Goose 101 allocations retain dates, cancellation release and parent account ownership without rewriting or automatic approvals. No new migration; deploy frontend/backend together. Prefer forward fixes: rollback loses automatic ceilings and older code rejects the expanded period-cap range.

## Daily reimbursement advances (2026-10-19, Goose 101)

This supersedes the older rule treating every period as a hard ceiling. Rates and per-claim caps still apply first. When a weekly or monthly cap is configured, approval may exceed the daily allowance, but the full award plus approved usage and other same-period pending reservations must satisfy every configured weekly/monthly cap. These caps are total ceilings, not additional pools; payment is not clipped to the daily allowance.

When both weekly and monthly caps are absent/zero and a daily allowance is configured, allocate today's remaining capacity, then tomorrow and successive days until the full award is covered. Existing allocations reduce those days' availability. No daily allowance means no advance. Periods remain Beijing calendar days, Monday-to-Sunday weeks and calendar months. Weekly/monthly totals count the full amount at first approval, not again on allocated dates.

Goose 101 adds private welfare_loss_quota_days rows containing frozen day ranges and a per-day amount, committed atomically with approval, audit and idempotency. Day numbers are Beijing calendar days since 1970-01-01; interval allocation does not expand one row per day even at the maximum award/minimum allowance. Approved, executing, cancellation-requested and completed cases retain usage. Confirmed cancellation releases that case's allocations without moving other cases. Configuration changes never rewrite allocations. Ownership follows the parent case through the existing account merge participant.

Today's used amount includes earlier advances allocated today. future_used_minor and future_reserved_minor expose approved and provisional usage from tomorrow onward. Pending reservations retain their creation-period semantics, current appraisal/rate/per-claim cap and exclude the current case during approval; they use the same daily allocator and are not payments. Legacy cases without allocation rows retain their first approval date; migration neither backfills/recalculates awards nor approves cases or creates game contracts.

Deploy the frontend, backend and Goose 101 together. Down refuses when allocation rows exist; old code ignores future allocations and must not be used as a direct rollback. Prefer a forward fix. Release evidence is maintained in [project status](../project-status.md).

## Legacy welfare reference repairs (2026-10-18, Goose 97)

Goose 97 creates welfare_case_reference_repairs without automatic renumbering. Explicit operations may repair verified unfinished UUID cases with no aggregate batch membership, delivery evidence or live/completed contract. Prefix and UTC creation date remain, using the shared short-reference sequence. Previous/new references, operator, reason and time are retained permanently. Issued contracts, aggregate sources and terminal records keep their references.

Automatic cash/growth/activity fulfillment and cancellation guards query the current reference and this case's recorded old reference. Matching requires the exact recorded title; other cases, stale references and prefix-similar titles cannot borrow aliases. Multiple valid contracts across old/new titles block completion; a live old-title contract blocks cancellation. Amount, items, recipient, current issuer permission, issue time and global claim guards remain. Original contract title and content token are preserved in evidence.

A repair changes only the reference and version, preserving amounts, states, application content, frozen rewards, claims, coin ledgers and batches. Back up and stop the application, then recheck exact records, bindings and contract synchronization within 30 minutes inside the transaction. Down refuses populated audits; retain the alias table and compatible program. See [project status](../project-status.md) for deployment evidence.

## Batch reference repairs and contract progress (2026-10-18, Goose 95)

Goose 95 creates a welfare-private repair audit table and does not automatically renumber historical batches. Explicitly selected legacy batches may be repaired only after backup, pausing settlement writes, and rechecking current contract evidence and frozen sources. One transaction records the old/new references, operator, reason and timestamp and updates the canonical reference. Existing valid unaccepted or completed contracts retain their references. Amounts, source records/references, claims and completion counts remain unchanged. Each batch permits one repair and permanently retains its old reference.

The worker queries both the canonical reference and recorded alias, including the deterministic 50-character legacy title, then deduplicates by game contract ID. Multiple active contracts block completion. Current main recipient, current administrator issuer, amount, items, completion time and global claim validation remain required. Observed game contract IDs are saved for unaccepted and deleted/cancelled/rejected/failed evidence; an ID is not proof of payment. Source records and the batch are completed only in the original verified completion transaction.

Batch `delivery_status` supports `awaiting_acceptance`, `waiting_contract`, `contract_deleted`, `contract_cancelled`, `contract_rejected`, `contract_failed`, `contract_mismatch` and `multiple_contracts`; mixed evidence or unclassified errors omit this status. Awaiting acceptance appears in history; other incomplete states remain in fulfillment. The payment copy field uses the ungrouped integer `floor(isk_minor / 100)` without changing the frozen approved amount.

Repairs do not create or resend in-game contracts. Administrators still create missing deliveries using the current reference. If both references have active contracts, reconcile them to a single intended delivery before rechecking; never force completion. Goose 95 Down rejects existing repair records. Recovery must preserve aliases/audit and run an alias-aware version; do not restore a Goose 94 binary, reset the sequence or overwrite the audit.


## Short contract settlement references (2026-10-18, Goose 94)

New records use `TYPE-YYYYMMDD-sequence`, for example `BATCH-20261018-000001`. EX, SRP, PVP, WF and BATCH share one non-cycling database bigint sequence; dates use UTC creation time. The sequence has at least six decimal digits and grows without truncation, giving a maximum reference length of 34 within EVE's 50-character title limit. References remain identifiers, not authorization: recipient, issuer, amounts, items and global contract claims retain their existing checks.

The migration changes only new generation, preserving existing records, numeric game contract IDs and UUID/GNV references. Retries, state changes and account merges never renumber records. For historical 51-character BATCH references, the Contract settlement ID field copies the exact first 50 characters accepted by the existing matcher; the complete stored reference remains unchanged. Other formats are not truncated. Goose 94 Down refuses once a short reference is saved; recovery must preserve the migration and sequence. Never reset the sequence or renumber records without the explicit Goose 95 repair procedure above. The Goose 41/57 UUID formats below describe historical behavior.


## Batch settlement item names

Batch creation freezes item type IDs, quantities and display names. Details for batches that already have names are returned directly from the frozen snapshot, without another SDE read. Legacy batches that lack names use an on-demand compatibility lookup through the existing SDE name service; an unavailable name falls back to the type ID. Names are presentation and copy-confirmation decoration only. In-game contract matching continues to use the frozen type IDs and quantities, and a name lookup failure does not block reading the batch.

## Batch recipient display (released 2026-10-03)

Before a contract is verified, the current main is the recipient. Once a single-recipient batch is verified and awaiting acceptance, the verified recipient is used for display and settlement. If the name is unavailable after unlinking, the ID is retained. Legacy multi-character lists still resolve to the current main.

When the game contract is synchronized but still awaits acceptance by the main character, the batch uses `delivery_status=awaiting_acceptance` and moves to Processed like a single contract; it is not counted as completed until the contract finishes.

EVE stores at most 50 characters in a contract title, while a `BATCH-YYYYMMDD-UUID` reference can be longer. The worker accepts the persisted first 50 characters and still verifies the main recipient, issuer, whole-ISK amount, item details, and contract state.

## Contract batch settlement (released 2026-09-30, Goose 57)

Administrators can combine welfare and exchange entries for one account using an idempotent `request_key`. The administrator creates one item-exchange contract for the frozen amount and items with the settlement reference in its title. New references look like `BATCH-YYYYMMDD-000001`. Legacy references and recorded aliases remain valid. Guoke coin rewards remain separate. Batches without a merged reference still use item-by-item verification.

## Rechecking the original batch contract

[Released](../history/settlement-recheck-20261225.md). A single-recipient batch pins the verified payee only when all entries are awaiting acceptance. An ID alone, a mismatch or a cancelled contract is insufficient. If the pilot remains bound, the worker uses that pilot's personal contract even after a main change.

After unlinking, the worker can verify the issuer's own synchronized contract only if the batch creator is still a site administrator and owns the issuing pilot. Conflicting ownership, ambiguous contracts, a different ID, an invalid reference or alias, issuance before batch creation, a different acceptor, incorrect amounts or items, or missing completion evidence block settlement. Missing evidence never triggers another payment.

One transaction claims the contract, closes the source records and batch items, and writes the audit. Stale workers, other contracts and retries cannot replace a completed receipt. Approved amounts retain their precision. The contract uses the whole-ISK floor of the batch total.

Each item records `pending`, `processing`, `completed` or `failed` plus its attempt count. A failed item does not roll back other completed items; the batch reports `completed`, `partial` or `failed`. Failed items with attempts remaining are retried up to three times, and an administrator can manually requeue them. Create, read and retry are administrator-only; the approval center remains a read-only aggregate and writes go through the welfare batch API. Goose 57 is active in production as `v0.1.0-contract-batch-merged-20260930`; real administrator mixed-batch, contract-claim and audit-closure checks remain a live acceptance task.

## Local update: personal reimbursement quota summary (2026-09-28)

The reimbursement page now exposes a personal quota summary scoped to the site account, selected corporation and reimbursement kind. It shows used, pending reserved and available amounts for today, this week and this month. Pending reservations use the currently available appraisal amount with the configured reimbursement rate and per-claim cap; a PVP case still being appraised does not invent an amount. Approval transactions include same-period pending reservations and exclude the case currently being approved. The summary and approval check share the same periods and active states, and an unset cap is shown as unlimited. The approval center remains an administrator-only work queue and does not duplicate quota configuration.

## Per-account reimbursement period caps (released 2026-09-25, Goose 49)

Corporation SRP (`srp`) and solo PVP reimbursement (`solo`) retain separate corporation-scoped rates and per-claim caps. The same reimbursement settings now offer daily, weekly and monthly approved-ISK caps per site account (`loss_daily_cap_minor`, `loss_weekly_cap_minor`, `loss_monthly_cap_minor`, in hundredths of ISK). All cap fields may be left blank in the UI; blank saves as zero, and zero or omission means unlimited. No cap applies by default. Nonzero period caps must be at least 1 ISK. All characters on one site account share the cap; corporations and reimbursement kinds are independent. Only the site administrator can change these settings.

Periods use Beijing calendar days, Monday-to-Sunday weeks, and calendar months. An award belongs to its immutable first `approve` audit timestamp, not the case update time. Approved, executing, cancellation-requested and completed cases consume the cap; confirmed cancellations release it. Previously approved cases count in the current period when a new cap is set, but their frozen amounts are not recalculated. The server calculates the rate and per-claim cap first, then rejects an approval exceeding any enabled period cap; it never silently clips the payment. The existing welfare transaction lock serializes the usage check and approval, and account merges aggregate by current ownership. Goose 49 adds query indexes only; policy JSON and the audit table remain authoritative. Migration, Go service and frontend were released together; a live administrator cap-setting and over-limit approval check remains to be completed.

## PVP reimbursement submission and appraisal (deployed 2026-09-24)

Submitting a PVP loss first validates the bound character, killmail evidence and duplicate-claim rules, then persists the application and a `welfare.valuation-check.v1` River job in the same transaction. The HTTP save request no longer waits for Jita market quotes or purchase-contract reads. The initial valuation state is `pending`. The worker runs the existing versioned `appraise` command against the applicant's frozen loss evidence and records success, missing quotes or timeout in the case and audit. A minute-based scan recovers persisted pending cases missed during startup or enqueue. Repeated jobs only process still-pending PVP cases; a stale quote cannot overwrite a concurrent review or withdrawal.

Automatic approval still requires a complete matching quote; manual pricing requires an explicit choice and reason. If the market or contract source is unavailable, the application remains saved and exposes retry appraisal rather than using a partial subtotal. No migration, ESI scope or external worker service is added. Deploy the Go service with the new job kind; cancel unfinished `welfare.valuation-check.v1` jobs before rolling back to a binary that does not recognize it. Live production save and queue latencies have not yet been measured.

## Activity benefits (deployed with Goose 48; live fulfillment pending)

A site administrator creates corporation-scoped projects in the Activity Benefits tab. Each project selects one current reward-library package containing fittings, items, PLEX or ISK; its coin amount is configured separately. A per-character claim limit can be configured, with 0 meaning unlimited. Project and application snapshots preserve the selected library version and full contents, so later edits or archival do not alter pending cases. Projects have stable `activity_<id>` kinds and an enabled flag. `POST /api/v1/welfare/activity/projects` enforces administrator and corporation scope, optimistic versioning, and request-key idempotency.

A member can select multiple currently bound corporation characters in one submission, optionally write application notes, choose a personal contract as supporting material, and attach 1–3 JPEG/PNG/WebP screenshots (2 MiB each; 7 MiB request limit). The submitted contract ID is supporting evidence only: it is not treated as a verified purchase or delivery contract and does not replace later contract-fulfillment checks. The server creates one independent case per selected character, so approval, contract matching and claim history remain separate; the same notes, contract ID, image and reward snapshots are copied to each case. Each selected character consumes one claim batch independently; one character's claims never consume another character's allowance. Before publishing, the full selection is checked against the signed-in account and target corporation. The production reverse proxy must allow at least an 8 MiB request body for multipart overhead; the API still enforces the 7 MiB total limit. If the proxy remains at its 1 MiB default, larger screenshots are rejected with an HTML 413 before reaching the API, so the UI cannot show a structured error. `POST /api/v1/welfare/activity/applications` accepts repeated multipart `character_id` fields (a single value remains compatible with older clients). Each character's case, images and audit are saved in its own transaction, and the server derives a deterministic per-character idempotency key from `request_key + character_id`, so retrying the same batch does not create duplicates. Applicant-provided reward contents are ignored. `GET /api/v1/welfare/cases/{id}/images/{ordinal}` permits only the applicant or a currently authorized welfare manager and returns `no-store`/`nosniff` binary content. A reached character limit rejects new batches; cancelled or rejected cases do not consume the limit.

Activity applications use a dedicated transaction advisory lock. Only activity submissions serialize with each other for idempotent publication; they do not wait behind the welfare publication lock used by contract delivery, reimbursement approval or background verification, so a delivery scan cannot push an upload past the HTTP timeout.

Applications enter the existing approval center and cannot be self-approved. Coin-only awards credit atomically at approval. If any physical or ISK reward is present, staff create a directed contract in game with the persisted settlement reference in its description. Shared River delivery checks enforce issuer/recipient bindings, corporation, issue time, exclusive contract claim, exact frozen items and whole-ISK payment. Attached coins credit only in the contract-completion transaction. Pre-approval withdrawal and post-approval cancellation review follow the existing welfare rules. Goose 48 adds only the project sequence and image table, does not backfill old cases, and refuses rollback once activity projects or cases exist. The Goose 48 baseline is deployed; live game-contract fulfillment still needs validation. The current claim-limit, contract-picker and screenshot-preview updates remain local and are not deployed.

## Local reward-library extension 2026-09-23 (deployed)

Growth policies freeze catalog `isk_minor` along with fittings/items/PLEX. Site coin awards remain separate. Any ISK component excludes a reward from the coin-only fast path; physical and cash delivery must match before attached coins are issued. Contract handoff exposes copyable frozen ISK. Existing snapshots default to zero cash and never follow catalog repricing. Migration, scheduling and rollback rules: [exchange guide](exchange.en.md).

> Status index (2026-09-23): this business capability is deployed; remaining extensions and live verification gaps are tracked in the [backlog](../backlog.md). See [current project status](../project-status.md) for versions. Dated/Goose introduction notes describe their historical stage, not today’s release state. Apply current repository migrations, not only the initial module version.

## Approval center integration (deployed)

Review, cancellation review, fulfillment and exceptions are centralized in the optional approval module. Source pages retain personal records and configuration. Original authorization, versions, idempotency, audits and automatic contract checks remain authoritative. Self-review, including exchange cancellation, is rejected by the original service. No duplicate records or ledgers are created; disabled-center configurations retain compatibility entry points. See the [approval center guide](approval.en.md).

## Unified fulfillment (released, 2026-09-21)

This section supersedes historical manual growth/capital linking, delivery and cancellation descriptions below. Goose remains 42; no new migration. Deployed as `v0.1.0-unified-fulfillment-20260921`; backup and production checks are recorded in [project status](../project-status.md).

- Exchange orders retain automatic delivery checks. Corporation/PVP reimbursement, growth and supercarrier/titan subsidy retain approval, then share contract information, automatic matching and settlement. Staff still create contracts in game.
- Copy the persisted settlement reference exactly into the contract description; preserve legacy references. Shared River scans about once per minute and checks cases about every five minutes, subject to ESI cache and contract synchronization.
- Require current recipient/issuer bindings, issuer welfare permission and reviewer permission, corporation, recipient, issue time after application, an unambiguous candidate and an exclusive global contract claim. Only finished with a matching acceptor and valid completion time settles. Partial, changed or conflicting evidence does not settle.
- Cash reimbursements/subsidies require price=0, reward equal to the approved amount rounded down to whole ISK and no requested goods. Growth requires price=0, reward equal to frozen ISK cash rounded down to whole ISK (zero without cash), and an exact multiset of snapshotted hulls, fitting items and extra goods. Already issued contracts paying the original exact decimal amount remain valid. Missing/extra/requested goods and BPCs fail. Host injection shares exchange's pure snapshot matcher without crossing private stores.
- Growth coins are credited atomically with physical settlement, ledger and audit. Repeated checks cannot double-credit. New coin-only growth awards complete at approval. Previously approved/executing coin-only awards require an explicit staff release; startup never backfills them.
- Legacy growth may reconstruct rewards only from complete saved fitting_evidence.fit. Missing evidence requires reapplication, never today's mutable library. Already manually linked contracts retain legacy verification. Manual linking remains API-only compatibility for old capital approvals without automatic status; new approvals reject it.
- Before approval, applicants withdraw directly; afterwards they request cancellation. Non-self staff confirm/reject after checking in-game non-delivery and voided contracts. Server evidence checks and settlement share a transaction fence; finished delivery takes precedence. Cancellation releases entitlement/purchase claims but keeps all delivery claims and audit, without clawing back delivered assets.
- execute/void/complete are disabled for unified kinds. release_coins requires an approved/executing coin-only growth snapshot, current version/request_key/note, a different authorized staff account and valid recipient binding. Credit and completion are atomic. Do not roll back to text-receipt or coin-unaware code after using this flow.


## Reimbursement cancellation review (Goose 42, released)

Deployed on 2026-09-21 as `v0.1.0-welfare-cancellation-20260921` with both frontend and backend. Backup, migration and production verification are recorded in [project status](../project-status.md).

- Corporation/PVP applicants can still withdraw submitted/information/external cases directly. For approved/executing cases, only the applicant can request cancellation with a reason; the case enters `cancel_requested`. Completed payments cannot be cancelled.
- Cancellation requests retain the killmail reservation, approved amount and settlement reference. River continues checking contracts. Outstanding contracts preserve cancellation review; a matching finished payment settles the case, invalidating stale review versions.
- A different account with scoped `corporation.welfare` management permission approves or rejects the request. Approval requires a note and an explicit in-game attestation of no payment and voided payment contracts. Missing cached contracts alone do not prove non-delivery. Under the welfare transaction fence, cached candidates must all be cancelled/deleted/rejected; live, completed, unknown, truncated or inaccessible previously linked evidence blocks cancellation. ESI is cached, so a real in-game check remains necessary.
- Approval releases only the killmail entitlement. Welfare and global EVE delivery-contract reservations and audit history remain. Rejection restores approved/executing according to the linked delivery. Original cases, request reasons, reviewer and checked void-contract snapshots are retained; this neither cancels a game contract nor recovers paid ISK.
- Commands `request_cancel`, `approve_cancel`, `reject_cancel` require id/version/request_key/note; approval additionally requires `confirmed_not_delivered=true`. Unsafe payment evidence returns 409 `welfare_cancellation_payment`. Run `npm run db:migrate` and deploy both sides together. Goose 42 Down fails with pending cancellation reviews; never switch directly to an older program unable to process this state.


2026-09-21 released (Goose 41): Automatic contract settlement references use `TYPE-YYYYMMDD-UPPERCASE UUID v4`: EX for redemptions, SRP for corporation reimbursements, PVP for PVP reimbursements. The date is the UTC date when the order/case is created. The database generates and persists the value; UI copying and exact matching use the saved reference. Retries, state/configuration changes and account merges never regenerate it. Existing GNV-EX numeric/UUID and GNV-WF numeric references are preserved. Other welfare kinds reserve WF but gain no automatic delivery behavior. Numeric ESI IDs, purchase contract IDs and primary keys are unchanged. Apply Goose 41 and deploy frontend/backend together. Once dated references exist, old matching code and Down are unsafe. Deployed to production as `v0.1.0-contract-reference-20260921`.

2026-09-23 deployed in `v0.1.0-contract-whole-isk-20260923`: the in-game contract amount uses whole ISK. Reimbursement, capital, and growth handoff copy the frozen amount rounded down to whole ISK, without decimals, separators, or a suffix. Automatic delivery matching uses the same whole-ISK amount. Approved amounts and reward snapshots retain their hundredths; previously issued contracts carrying the exact decimal amount remain eligible for verification. Newly approved cash reimbursements/capital subsidies and newly configured growth ISK rewards must be at least 1 ISK so rounding cannot produce a zero payment; coin-only and item-only rewards may use zero ISK. No migration; live contract validation remains pending.

2026-09-21 historical release: frontend `v0.1.0-welfare-amount-copy-20260921` copied two decimal places. The whole-ISK contract rule above supersedes that display behavior.

## 2026-09-21 reimbursement rates, caps and automatic ISK delivery (released)

This section supersedes manual linking/delivery for corporation/PVP reimbursements. Capital and growth delivery flows remain unchanged. Frontend and backend were deployed together as `v0.1.0-welfare-loss-payment-20260921`; no new migration or session reset was required. Existing approved amounts are preserved.

- Site administrators configure each corporation/kind separately under Reimbursement settings: `loss_rate_bps` 1–10000 (0.01%–100%) and `loss_cap_minor` in ISK cents (0 unlimited). Missing settings retain 100%, unlimited. Enabled/date/fitting/skill fields do not gate loss eligibility. Final award is the assessed amount times the rate, rounded down to cents, then capped; it must remain positive. Existing PVP quotes still include the market module's own ratio; reimbursement discounts apply to that saved assessment.
- Approval reads and freezes current settings transactionally in `detail.rule`/`policy_version`. The UI sends `loss_policy_version`; changed settings return a conflict. Existing approved awards never change. Pricing evidence, manual-assessment reasons, attendance, self-review restrictions and audit remain. ISK delivery does not credit coins.
- Host-injected EVE `RedemptionContracts` and identity binding services use the shared River welfare queue. Minute scans schedule each case for another check in five minutes using persisted timestamps. Only the recipient's authorized local personal-contract cache is read; no network calls occur in the publication transaction. Old approved unlinked loss cases are included; a valid reviewer with current permissions is required.
- Contract description must equal the saved settlement reference, ignoring surrounding whitespace. Require item_exchange, correct recipient, a bound issuer on another account with welfare or compensation management permission for that corporation, issue time after application, price=0, reward equal to the approved amount rounded down to whole ISK, complete items and no requested goods. Already issued contracts paying the original exact decimal amount remain compatible. Purchase contracts cannot serve as payment contracts. Reference matching never replaces authorization or amount checks.
- Under ordered character/account/welfare locks, recheck ownership, permissions, version and evidence. Multiple live candidates, missing items, mismatches and global contract-claim conflicts remain unresolved. Valid evidence is frozen with `automatic=true` and globally reserved; only finished, correct acceptor, valid completion time and unchanged content completes delivery. Missing/cancelled/changed evidence retains its reservation and is never silently replaced. Checks are idempotent; account merge preserves case reference and provenance.
- New `execute`, `void`, `complete` and `link_delivery` commands are blocked for srp/solo to prevent manual completion or releasing entitlements during automatic payment. Previously manually linked contracts retain their original verification, including physical deliveries. Details emphasize award and contract information; valuation/loss/notes/audit are expandable. Pending valuation opens by default. `payment_status` is read-only.

No migration or new ESI scope. Deploy frontend and backend together. Do not roll back to code ignoring rate snapshots or automatic cash evidence after new records exist. Local fixtures cover verification; real in-game cash contract creation, acceptance and ESI roundtrip remain to be verified.

2026-09-21: Reimbursement contract copy fields are deployed in frontend `v0.1.0-welfare-copy-20260921`. Backend approval and delivery verification remain unchanged; no migration was required.

2026-09-21 local: Approved/executing corporation and PVP reimbursement details provide managers other than the applicant with copyable recipient and GNV-WF-case-number fields, until a delivery contract is linked. The stable reference is a manual contract description aid, not an ESI contract ID or payment proof. Existing linking/verification remains unchanged; no automatic matching, contract creation, payment or migration is added.

2026-09-21: Fixed the three-second authorization context leaking into reimbursement processing and causing 503 responses during slower valuations. Authorization and business budgets are separate; PVP valuation retains its eight-second budget. Unavailable pricing may be saved for review but incomplete subtotals cannot be approved. Original request cancellation still propagates. No migration is needed. See [login implementation](eve-login.en.md).

2026-09-21: Growth benefit claim-history editing no longer asks administrators for verification evidence. The UI supplies an operation summary; existing audit, version checks, old evidence and duplicate-claim protection are preserved.

2026-09-20: Supercarrier and titan rates are independently configurable per corporation/category from 0.01% to 100%, with two decimal places. Missing values retain 10%/5%. Optional integer subsidy_rate_bps accepts 1–10000 (100 = 1%); zero/out-of-range values are rejected, including while disabled. Use enabled to close applications. Applications freeze the policy in detail.rule; approval uses that snapshot, rounded down to ISK cents. Later changes never reprice old requests, approved awards or deliveries. Legacy snapshots without the field retain 10%/5%. No migration; configuration remains site-admin-only. Do not roll back to code ignoring custom rates after such applications exist.

2026-09-20: Supercarrier/titan identity eligibility uses the existing valid character binding, without manual verified status or prior unused-history registration. Empty/unknown/unused history permits eligibility; used history, recorded claims and pending reservations still prevent duplicates. The UI offers Unrecorded/Previously claimed, preserves legacy verified/months, and leaves audit history intact. Character ownership, corporation scope, purchase evidence, separate reviewer and ISK delivery checks remain enforced; legacy ordinary-capital cases are unchanged.

2026-09-20: The capital eligibility form no longer asks for Active months or verification evidence. Saving preserves existing months and supplies an operation summary for the existing audit. Identity verification and category claim history still apply; other forms and backend validation remain unchanged.

2026-09-20: Supercarrier/titan subsidies now open immediately via the enabled switch; no effective date input or date gate remains. Saving clears effective_at; existing empty/future/invalid legacy dates do not restrict applications. Historical snapshots are preserved. Other benefit date rules and purchase/history/review/delivery checks are unchanged.

The capital configuration UI now shows category, enabled switch and editable rate by default. Optional fitting/skill/note fields are collapsed under More settings; their lists load on expansion. The unused reference-price input is hidden while its stored value is preserved. No corporation, evidence, history or API rules change.

## 2026-09-20 Supercarrier / titan ISK contract subsidies (local)

This supersedes manual character/hull/evidence input and manual pricing for new supercarrier/titan requests. Only these two categories are exposed for new applications. Default rates are 10% for supercarriers and 5% for titans, rounded down to ISK cents; no coin credit or full-price reimbursement.

Applicants provide only a purchase contract ID. The server searches authorized personal contract snapshots of their currently bound in-corporation characters and identifies the actual buyer. It requires a finished item exchange, positive purchase price, no reward/requested goods, exactly one eligible hull, and complete items. Included fittings are part of the total purchase price. The purchase snapshot, hull and price are stored; publication and approval recheck binding/access/content token inside the transaction without network calls. Client character/hull/amount fields cannot override the evidence.

Existing verified/unused category history requirements remain. Pending requests reserve the account category and purchase contract; cancelled/rejected requests release this logical reservation. All characters share the once-per-account/category allowance. Merge blocks overlapping pending capital entitlements, preserving completed history and original audit. No migration is added.

Administrators manually create a private in-game item-exchange contract paying ISK to the purchase character, then explicitly confirm a recommended or entered contract. It must originate from the target corporation, postdate the application, differ from the purchase contract, have price=0 and reward exactly matching the approved amount, and request no goods. Extra included items are permitted but never offset cash. Negative prices, reverse/mixed payments, partial items and wrong recipients are rejected. The existing global contract claim prevents reuse across welfare/exchange.

The River welfare delivery queue marks completion only for finished status, matching acceptor, valid completion time and unchanged terms under the confirmer's current permissions. Creating a contract alone is not delivery; invalid/cancelled/failed contracts keep their reservation. Manual text receipts cannot complete these subsidies. No game contract creation or wallet payment API is invoked.

The existing commands and cases/{id}/contracts endpoints are reused. detail.purchase is server-owned evidence; invalid purchases return 409 welfare_purchase_required. Older pending requests without purchase evidence must be withdrawn/reapplied; already approved legacy requests retain their approved amount and settle by ISK contract. Do not roll back to a version ignoring this evidence or permitting manual completion.

Sources: [CCP item exchange guide](https://support.eveonline.com/hc/en-us/articles/206758389-Item-Exchange-Contract), [official OpenAPI](https://esi.evetech.net/meta/openapi.json). On 2026-09-20 the reward description still says Couriers only, while local synchronized item_exchange samples contain price=0/reward>0. Matching intentionally fails closed on other representations; a real in-game cash-only private-contract creation/acceptance/ESI round trip remains unverified. Local implementation only, not deployed.


2026-09-20: all growth projects are displayed together. Each project checks the user’s bound characters in that corporation until one qualifies, or an account-wide claimed/pending/closed state is reached. Only qualified projects show Apply; the dialog rechecks the recipient. For case listing, kind=growth filters the growth_ prefix before database pagination. Applications still use a concrete project kind and existing account/corporation authorization.

Growth-history options are now Not recorded / Previously claimed. Legacy unknown/unused values display as Not recorded; untouched fields retain their stored value. Backend compatibility remains, with no migration. Growth eligibility still uses skills and account-plus-hull claim records; capital-history options are unchanged.

2026-09-20: the protected members response adds optional main_character_name. After the existing corporation and valid-binding checks, the host batch-resolves names through identity.MainCharacterNames. The main character need not belong to that corporation; its name is display-only and does not expand data access. Account selectors deduplicate by account and show the main name, falling back to the character name for older responses.

2026-09-20 local UI: growth rewards, recipient, qualification and Apply are grouped together. Administrators expand Project management for configuration, new projects and Past claims; record scope is selected above the history list. Past claims replaces Growth eligibility and only maintains historical claims. The unrelated identity-verification input is hidden while its existing value is preserved. Growth records omit the inapplicable approved ISK amount. Server eligibility, member-initiated applications and review by another account are unchanged.

## 2026-09-20 Automatic qualification and lifetime hull allowance (local)

This supersedes the per-project/manual growth eligibility rules below. Each site account can claim growth benefits once per ship type, across all linked characters and corporations. Different hulls are independent. Fitting/plan edits and project deletion/recreation do not reset receipts. Separate unmerged site accounts are not automatically identified as one natural person.

The growth page checks automatically on entry and selection changes and refreshes every 30 seconds. Current fitting prerequisites and optional skill-plan requirements are merged by maximum skill level. Authorized historical skill/queue observations remain usable during refresh; missing/conflicting data or removed sources yield unknown. The server recomputes on application and transactionally guards fitting/plan/policy versions. Qualification permits application only, not automatic approval or delivery; manual verified/unused growth profiles are no longer required. Capital rules are unchanged. Accepted cases retain their reward and qualification snapshots; legacy pending cases without qualifying evidence must be withdrawn and reapplied.

Pending/completed cases use their original ship type. Manual used history resolves through retained policies/configuration audits and legacy hull mappings; deleting a policy does not erase its audit. Approval reserves account plus hull. Starting and completing delivery also recheck the allowance, including legacy approved cases. Concurrent cross-project requests share one allowance; cancellation/rejection/void of an undelivered approval releases it, completion does not. The existing account merge participant now checks cross-project hull conflicts in both directions. Pending conflicts block merging; historical completed duplicates remain preserved and prevent future claims. No new table/migration/scope, and no live ESI calls. Do not revert to binaries enforcing project-only limits.

GET /api/v1/welfare/growth/check?corporation_id=&character_id=&kind= checks only the caller's bound character in the target corporation. It returns state (met/missing/unknown/claimed/pending/closed), nullable remaining_sp and observed_at. Applications return 409 growth_skills_required when unqualified and growth_already_claimed when occupied. Local only, not deployed.


Goose 39: linking a welfare delivery also uses the host-injected EVE ClaimDeliveryTx shared reservation. Migration backfills existing welfare_claims. A contract cannot settle both welfare and exchange; welfare still requires its existing manual confirmation.

## 2026-09-20 One claim per project per person (local)

The confirmed limit is **once per growth project per person**, not one choice across all projects. All bound characters share their site account's allowance, while different projects remain independent. Under the existing welfare publication lock, new applications check account plus project for pending/in-delivery/completed cases, manually recorded used history and existing claims, returning 409 `growth_already_claimed`. A successful identical idempotency-key retry returns its original case; concurrent submissions from different characters create only one case. Withdrawal, rejection or voiding an undelivered approval permits reapplication; completed rewards remain consumed.

Approval-time unique claims remain. Account merges preserve cases, history and reservations; changing the main character or unbinding does not reset allowances. Old pending cases are not deleted. Site accounts are not verified real-world identities: separate unmerged accounts require administrator review and explicit account merging, never automatic matching by QQ/KOOK. No migration; not deployed.


## 2026-09-20 Growth applications without extra form fields (local)

Growth applications submit only the recipient character ID. The server resolves the project, ship, rewards and associated fitting/skill evidence. Contract ID, intended use and proof fields are removed. One bound corporation character is displayed automatically; multiple characters require selecting the recipient before confirming rewards. Only growth applications allow empty description/evidence, retaining length limits and older clients' supplied text without inventing evidence.

Application-time policy enablement/effective date, character ownership/corporation and policy-version checks remain. Eligibility history, account-level once-only claims, self-review restrictions and delivery receipts remain in review/delivery. Skill snapshots do not imply automatic approval or rewards. Reimbursement, capital and reviewer-requested supplementary workflows retain their requirements. Existing commands/apply accepts a minimal detail of `{character_id}`; no migration or scope, not deployed to production.


Deployed to production on 2026-09-20 in `v0.1.0-reward-library-20260920` (Goose 37). Sections marked local retain their historical context; see [release verification](../project-status.md) and [deployment](../deployment.md) for current status and recovery boundaries.

## Growth reward library integration (2026-09-20)

Physical rewards now select the shared library; Nutshell Coins are configured separately. Saving pins the library version and full physical contents, so later edits/archival do not rewrite existing commitments. The training target remains a corporation fitting; packs containing other corporation fittings are rejected. Legacy inline policies remain compatible; editing selects a library entry. See [library guide](exchange.en.md). Direct inline reward editing below describes the previous UI.


## Growth projects and configurable rewards (2026-09-19, local)

Add a growth project from the corporation fitting library through Welfare → Growth benefits → Add project. The four legacy hull types are no longer the only choices. Current site administrators configure projects; members apply for their own characters; scoped welfare staff review and confirm delivery without self-approval or self-delivery.

- Each fitting has one stable project key, `growth_fitting_<fitting_id>`; the source cannot be changed after creation. The server reads its name and hull from the authorized corporation library. An optional skill plan provides evidence for manual review.
- Combine up to 10 fitted ship entries (1–100 each), 30 local SDE item entries (1–1,000,000 each) and 0–10,000,000,000 Nutshell Coins at 0.01 precision. At least one reward is required; item-only and coin-only rewards work. Duplicate entries, unknown types and cross-corporation fittings are rejected.
- Applications snapshot the rule, quantities, coin amount and complete reward fitting contents/versions. Client-supplied rewards are ignored. A concurrent policy edit blocks submission. Later rule/fitting edits do not recalculate existing cases. Disabling closes new applications while preserving existing delivery promises; deleted source fittings can still be disabled without replacing their settings.
- Eligibility remains manually verified per account and project, once across all alts. Approval reserves the entitlement; only cancellation before execution releases it. Legacy hull histories are retained but not automatically mapped to new projects. Administrators must reconcile historical claims before marking a new project unused.
- Staff deliver all physical rewards in-game and record a receipt. Completion credits the snapshotted coins through the host-injected exchange.WelfareGrantTx in the same transaction as the case and audit. Failure rolls everything back; retries do not credit twice. The source remains welfare_grant, keyed by the globally unique case ID. No PAP-rate change or automatic game contract creation.
- Existing records receive no retrospective awards. Direct grants remain administrator-only; growth fulfillment follows approved project settings. Partial physical delivery, automatic recovery and full growth-case reversal are not implemented. Preserve the original delivery history when correcting mistakes.

The existing command endpoint accepts configure/apply/approve/execute/complete. Config adds server-owned project_name and rewards (fittings/items/coins_minor); Detail.rewards is a server-generated evidence snapshot. Admin-only `GET /api/v1/welfare/items?corporation_id=<id>&q=<query>` searches local SDE (2–80 characters, 30 results). Account/corporation checks, current permissions, CSRF, versioning and replay guards remain enforced. Localized item names are response projections only.

No new migration or ESI scope; existing Goose 31/36 storage is reused. Enable fittings for configuration, skills for optional plan links and exchange for coin fulfillment. Account merging retains claim conflicts and currency provenance. Once growth reward records exist, do not run older code that ignores their snapshots or coin fulfillment; deploy matching frontend/backend. Local only, not production. Legacy four-hull wording below is historical.

2026-09-19 bilingual data update: business requests send `Accept-Language: zh-CN|en`; the server selects presentation language in request context and returns `Content-Language` and `Vary: Accept-Language`, retaining private-response `no-store`. Local SDE type/system names prefer the requested language, with the other language, existing type-name cache or ID as fallback. Generated contract summaries and registered server messages follow the locale. Player names/notes/descriptions, business IDs, permissions, prices, content tokens and ESI caches remain unchanged. No new migration, scope or SDE import; local only. See [interface language](../ui/language.en.md).

## PVP valuation (2026-09-19, local)

New `solo` applications receive a server-produced valuation snapshot; approval and delivery remain human-reviewed. Corporation reimbursement retains its manual amount and confirmed-attendance requirement. Existing pending cases can explicitly refresh their quote; approved/completed cases are not repriced or backfilled.

- A supplied purchase ID takes precedence. Read only the applicant character's synchronised personal contract under existing object access. Require an item exchange, exact `finished` status, the correct buyer, completion before the loss, complete items with exactly one matching hull, no requested items or reward. Use the total contract price without the market ratio. Invalid, multi-hull, zero-price or unavailable evidence requires manual valuation, never silent market fallback. Procurement evidence does not prove that this exact ship was lost.
- Without a purchase ID, price one hull plus **all killmail items**, including fitted items, cargo, drones, charges and flattened nested contents; use destroyed plus dropped quantities. Reuse market's Jita 4-4 buy/sell midpoint and unified ratio, identifying items by type ID. Quotes reflect available current prices, not historical loss-time prices. Mutations and blueprint-copy valuations still need human judgment.
- Missing any two-sided quote prevents automatic approval from a partial subtotal. Missing reports, service outages and zero adjusted totals retain the application for manual review. Reviewers may explicitly choose manual pricing with an amount and reason; submitted snapshots cannot forge prices. Own-case approval remains forbidden.
- Store source, item amounts, quote observations, appraisal time, ratio/config version or purchase contract snapshot. Refresh is restricted to pending PVP cases and the owner or scoped welfare staff. Old snapshots remain in audit. Contract access is not broadened for reviewers; an applicant can refresh their own purchase evidence.

`POST /api/v1/welfare/commands` adds `appraise` (id/version/request_key/note) and the `approve` flag `manual_pricing` (default false; PVP only). Server-owned `detail.valuation` and `detail.pricing_mode` expose evidence and review choice. Missing complete quotes or amount mismatches return 409 `welfare_valuation_required`. Fetch prices before opening the publication transaction; use shared ESI cache/budgets with an 8-second reimbursement quote budget, leaving time under the 15-second HTTP write deadline (standalone appraisals still allow 25 seconds). Case versions, request-key replay and existing audit remain effective. Delivery recommendations, explicit confirmation and finished-contract verification are unchanged.

No new migration; market pricing requires enabled market and Goose 36. Disabling market preserves evidence/manual review and purchase pricing. Case merges carry snapshots and preserve original audit. Deploy matching frontend/backend; do not roll back to code that drops valuation fields. Not deployed to production; real reimbursement review/game delivery validation remains pending. Earlier manual-price descriptions below are historical for PVP and superseded by this section.

## Contract recommendations and explicit confirmation (2026-09-17, local)

Goose 35 adds a persistent delivery-check clock. Current site administrators may review suggested contracts or search an already synchronised contract ID for approved/executing corporation or PVP reimbursement cases. Every lookup rechecks case and contract object access; welfare permission does not grant unrestricted contract access.

Candidates are item-exchange contracts addressed to the exact applicant character, issued by the case corporation or one of its members other than the recipient, created after the loss, with complete items including the lost ship type. Each visible source scans up to 50 newest matching records; the merged list is deduplicated and capped at 50. Ship-type matching does not establish fitting/value equivalence: administrators explicitly inspect all quantities, requested/provided items and contract price (missing upstream values remain unknown). Pure ISK contracts, auctions, courier deliveries and splitting one contract across cases are not supported.

Confirmation stores source scope, reviewed terms fingerprint, full evidence and actor/time atomically with version checking, the exclusive delivery:<contract_id> claim and audit. Existing detail.contract_id remains submitted purchase/evidence data. Applicants cannot confirm their own case. A confirmed association cannot be silently replaced.

The shared River welfare queue scans each minute and checks due cases every five minutes using local contract data only; existing ESI cache/scope rules remain unchanged. Only exact finished status, matching acceptor, valid completion timestamp not before issue time, unchanged terms and complete valid items finish the case. Already-finished contracts are checked identically at confirmation. Failed/cancelled/deleted/reversed, one-party-finished, missing evidence or changed terms never imply delivery. Background checks retain current confirmer admin/corporation/contract access and recipient binding checks; loss of access remains pending with River failure records. Claims remain reserved on anomalies; unlink/replacement and partial delivery are not implemented.

Linked cases reject manual complete; unlinked manual-receipt and growth/capital workflows remain available. No historic cases are automatically associated. Evidence survives original ESI record removal. Wallet records do not determine reimbursement. Existing account merge moves cases while preserving confirmation/audit provenance; a merged self-confirmation is rejected.

API: GET /api/v1/welfare/cases/{id}/contracts?contract_id= and POST /commands action link_delivery with id/version/request_key/note plus delivery.owner_kind/owner_id/contract_id/content_token. The host injects the EVE evidence service; stores remain private. Back up before npm run db:migrate (Goose 35 plus River). Disabled modules snooze old jobs. Cancel unfinished welfare.delivery-scan.v1 and welfare.delivery-check.v1 jobs before rolling back to a binary without them. Down refuses existing delivery associations; use a recovery version that preserves linked-case guards. Local only; live in-game delivery remains unverified.


User decision on 2026-09-16: reimbursement delivery checks use contracts, not automatic wallet matching. The current implementation is described above. See [ISK wallets](wallet.en.md).


## Current attendance requirement (2026-09-16)

Corporation reimbursement (`srp`) now requires a confirmed attendance loss for the same corporation, account, character and killmail, with the attendance entry marked present. Candidate/rejected losses, absent entries, another account’s history and a typed event ID do not qualify. The event need not be closed or have PAP awarded. PVP reimbursement (`solo`) remains available without attendance; new alliance applications remain paused.

The list resolves attendance links in a batch; an unlinked loss offers only PVP reimbursement without an additional explanatory attendance warning. Submission and approval lock and recheck the association, including administrator manual entries. The server assigns the event ID; approval requires the same confirmed link. Revocation or absence returns HTTP 409 `welfare_attendance_required`. Legacy pending corporation cases without a valid link cannot be approved: cancel and resubmit after confirming the loss. Already-approved awards are not recalculated. No automatic awards, loss confirmation or policy-configuration gate is introduced.

Only corporation (`srp`) and PVP (`solo`) reimbursement are open for new applications, both using human review. Alliance (`alliance`) applications are paused for members and administrators, including manual entry. Historical records and type compatibility are retained; the three-type naming below is historical context.

Current reimbursement uses bound-character submissions and human review. See [current loss rules](character-losses.en.md). Legacy policy/qualification setup below no longer gates losses: no legacy fixed percentage, effective-date, identity-verification or PVP day limit applies. PVP pricing follows the current valuation section above. Growth/capital rules remain unchanged; historical loss configurations are retained but ignored.

The Chinese reimbursement labels are now 军团补损 (corporation reimbursement), 联盟补损 (alliance reimbursement) and PVP补损 (PVP reimbursement), mapped to the existing `srp`, `alliance` and `solo` keys. This is a naming change only: calculations, alliance-outcome verification, daily limits, permissions and existing records remain unchanged.

2026-09-16: local first version, Goose 31; not deployed to production. [中文](welfare.zh-CN.md). `/welfare` covers loss reimbursement, growth ships, capital subsidies and administrator-initiated Guoke coin grants.

## Setup and operating boundaries

Qualification editing is also scoped by page: Ship losses verifies member identity for solo-PVP review; Growth edits its four ship histories; Capital edits supercarrier/titan history and Active months. Identity verification remains an account-wide field. Each form preserves hidden histories/months, and version checks reject stale concurrent writes. Ship losses exposes explicitly labeled Qualification and Reimbursement policies administrator buttons.

Configure reimbursement policies from the settings icon on the Ship losses page: fleet SRP, alliance fallback and solo PVP only. Growth and capital policies are configured within their respective welfare tabs. Each dialog lists only its own category; the reimbursement case tab and coin-grant tab expose no policy entry. Saving refreshes affected state. Existing administrator and version checks remain enforced by the server.

Add `welfare` to the existing MODULES list while retaining system, identity, eve, access and exchange. Fitting/skill associations use the delivered fittings and skills services/pages. Goose 32 adds [character loss synchronization](character-losses.en.md) with an existing EVE scope; it does not add automatic game payments. Migration creates no policies, qualifications or currency awards.

Administrators explicitly publish per-corporation policy versions with an effective timestamp including timezone, conditions, fitting/skill references and reference price. Growth policies require matching corporation fittings and skill plans for Gila, Ishtar, Loki and Absolution. Administrators verify historical once-only entitlements and record final Active months; missing history is unknown, not unused. Monthly activity is not inferred from online time or PAP.

Members submit an owned, bound character, a ship selected from local SDE search, relevant KM/contract/event IDs, time, explanation and evidence text/links. Goose 32 also allows selecting a synchronized victim report; the server verifies and snapshots ship/time/system/items. Linked fitting and skill checks are snapshotted separately. This release does not automatically import attendance loss candidates, obtain KB prices, match contracts or confirm delivery from ESI. The reviewer verifies those references and actual game receipts. Additional evidence is text/links, not uploaded attachments. A fitting-library snapshot is not proof of the fitting at the instant of loss.

## Cases and qualifications

The reimbursement tab exposes Manual entry only to current site administrators; delegated welfare management is insufficient. Members apply from synchronized reports at `/losses`. Growth and capital applications remain available. Manual entry still targets the operator's own bound character; recording on behalf of another member is not introduced. The server checks administrator status before validation and publication. `synced_loss=true` requires actual local evidence and cannot bypass this restriction. Existing resubmission and withdrawal rules remain unchanged.

Submitted → approved → executing (game operation pending verification) → completed. Information requests, waiting for alliance, rejection and withdrawal remain explicit audited branches. A member cannot approve, execute or complete their own claim. Members can withdraw only before approval. Staff can void an approved case before execution and release its claims. Executing cases cannot be cancelled or automatically paid again; unknown external outcomes require verification. Dedicated delivery-exception, paid-ISK adjustment and historical-input correction workflows remain future work.

Amounts use integer hundredths of ISK, flooring fractions below 0.01 ISK:

| Benefit | Rule |
| --- | --- |
| Corporation / historical alliance reimbursement | Manually entered award; no legacy percentage or daily limit |
| PVP reimbursement | Purchase-contract price first; otherwise hull plus all items at midpoint times market ratio. Human approval; explicit manual pricing requires a reason. |
| Growth ships | Each of the four ships once; reviewer confirms actual free-contract acceptance |
| Ordinary capital | 10% of approved basis and three previously unused confirmed Active months |
| Supercarrier / titan | 10% / 5%, separately once; ordinary capital cannot be used for these ship groups |

A KM has one effective primary claim across channels. Approval reserves qualifications; completion retains them. Growth zero-price contracts do not automatically establish a zero SRP basis. Purchase duplication currently uses contract ID plus ship type, not individual hull units within a bundled contract. Precise ordinary-capital eligibility and valuation are reviewed under the published policy. The proposed seven-day application window is not imposed.

## Direct coin grants

Only a current site administrator can grant coins; welfare staff permission alone is insufficient. Choose one or up to 100 accounts, enter each amount and reason, preview the total, then explicitly confirm. Multiple characters of one account do not create extra recipients; duplicate accounts are rejected. Per-member amounts range from 0.01 to 10,000,000,000 coins using integer hundredths.

The grant case, exchange entitlement, coin ledger and audit are committed atomically. The sole registered source is `welfare_grant`, referenced by case ID. PAP conversion mode/rates remain unchanged. Member case history contains only their own grant, not the whole batch. Retries with the same key/body do not credit again.

An administrator can fully reverse an erroneous grant with a reason. Original amounts and entries remain; the entitlement becomes zero. A reversal after spending may create debt, blocking further spending under existing exchange rules without deleting orders. Partial reversal and general account freezing are not included. The ledger service rejects new grants when exchange is disabled while retaining correction support. The current welfare runtime dependency requires exchange, so disabling exchange also requires disabling the welfare UI; restore the dependency before performing corrections through the page. Re-enabling does not backfill awards.

## Authorization, ownership and merges

`welfare.self` is only the protected entry capability. `corporation.welfare` delegates full corporation-scoped welfare review/delivery, while `corporation.welfare.compensation` is limited to `srp`/`solo` reimbursement approval and delivery checks; the approval center filters its queue to those loss kinds. The compensation grant cannot configure policy or process growth, capital, coin, or reversal operations. CEO/Director game roles do not imply either website capability. Policy/history administration, direct grants and reversals require the current site administrator flag. Staff access does not grant unrelated ESI, contract or wallet privileges. Management lists restrict records to currently bound corporation members; owners retain access to their own historical cases.

Welfare uses account ownership, original-account provenance and the explicit account-merge chain rather than a separate natural-person platform. History is manually verified; names and QQ/KOOK do not merge identities. Main-character changes/unbinding do not reset qualifications. The welfare merge participant remains registered when its UI is disabled. Pending duplicate reservations or conflicts with the other account's used history return `merge_business_conflict`. Completed records remain, qualifications/months are unioned, and the merged history can require reverification. No new grant is generated by a merge.

Lock order: character locks where applicable, sorted identity active-account shared row locks, short welfare publication lock, then wallet/account-source locks. All welfare publication transactions are serialized by the module lock; external evidence collection occurs beforehand. No game network operation runs inside a publication transaction.

## API and release

See [OpenAPI](../../api/openapi.yaml). Prefix `/api/v1/welfare`:

- GET `/context`, `/ships`, `/cases`, `/cases/{id}`, `/members`, `/profile` with corporation/owner scope checks. Case pages use a 30-row cursor.
- POST `/preview` returns an administrator grant quote without mutation.
- POST `/commands` accepts configure, profile, apply, resubmit, approve, information, external, reject, cancel, execute, complete, void, grant or reverse. Every action validates its permissions and state.

Writes require session/profile/CSRF checks and a UUID request key; existing records also require the current version. IDs/versions are decimal strings; amounts are integer `*_minor` values. Identical retries replay; changed request bodies, versions or occupied qualifications return 409. Retry uncertain grants with the same key or check their records before creating another.

Back up before `npm run db:migrate` (Goose 31 and River), enable the module and start matching frontend/backend builds. Down is blocked when welfare cases exist. Disabling UI preserves data and merge participation. Once welfare records exist, do not roll back to an old binary that omits welfare from account merges; restore using compatible code. No production release was performed in this delivery.
# Decision reversion (deployed 2026-10-30)

An authorized non-applicant may return an eligible undelivered approval or rejection to review, with a reason. The operator must confirm no game payment occurred and related contracts were cancelled. The service rechecks known contracts and archives the prior case, quota and contract evidence; quota and non-delivery entitlements are released and checked again on reapproval. Settlement references and delivery reservations remain intact. Completed cases and cases in settlement batches cannot be reverted. A cancellation decision can separately return to review; reopening an approved cancellation requires reconfirming nonpayment and atomically reclaiming the original entitlements, and is refused if they are occupied. An absent cached contract is not proof of nonpayment.

## Capacity checks when reopening decisions (deployed in 12.2.5)

Before reopening a rejected activity claim or an approved cancellation, and again before approval, the service checks the per-character limit frozen at submission. The transaction shares the application lock and counts distinct batches for the same account, corporation, project and character. Legacy cases without a batch ID count individually. Case status reserves the slot, so a cancellation can return to review even without a separate entitlement key. If other batches have consumed the allowance, the operation returns 409 `activity_already_claimed`, preserves the case state and credits no coins.

Reopening an approved corporation or PVP reimbursement cancellation immediately reserves the frozen award again. The service uses the Beijing calendar month of the latest approval audit and the current effective monthly cap. It includes existing usage and other pending reservations for the same claimant, corporation and reimbursement type. Exceeding the cap returns 409 `welfare_loss_quota`, leaves the case cancelled and does not reclaim the killmail. Successful restoration preserves the award, daily allocations and consent record. Reopening a rejected cancellation does not double-count the quota it retained. No migration is needed.

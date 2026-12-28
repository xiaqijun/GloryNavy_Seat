# Approval center

## 12.2.11 Refresh after commit

Welfare changes refresh the affected summary after commit. Starting a merged batch refreshes the redemption orders that entered delivery. Once the shared contract is verified, the index publishes all changed welfare and exchange summaries in one transaction, keyed by source and ID. Each callback has a one-second budget for the entire set. Periodic reconciliation repairs a missed publication without repeating a decision or delivery.

A receipt can change without incrementing the order version. The publisher compares the reconciliation marker and the affected index rows before and after the source reads. A conflict allows one fresh read of the set. The index does not grant access. Current scope and source state determine detail visibility and valid actions.

## 12.2.10 Corporation loans

Applicant options come from loans in corporations the viewer manages. The index and source preserve submission time, review note and the last review or reversal actor. Only `submitted` enters pending review. Funding and repayment stay in history with filters including `active`, `defaulted` and `settled`. Details read the current case and check its management scope. Borrowers cannot reverse their own reviews. Funding or any payment intent blocks reversal.

After creation, review, cancellation, reversal, disbursement or repayment commits, the host gives the individual corporation loan index update up to one second. Periodic reconciliation repairs missed updates without repeating the business action. Personal pools remain excluded.

**12.2.7 Merged fulfillment**  Administrators may read their own batches but cannot retry them. Details omit duplicate-payment candidates for the recipient. A retry of a legacy batch without an account checks the owners of the affected source records. Unresolved contracts block handoff.

**12.2.6 Handoff checks**  For authorized welfare items, handoff also depends on a cache check of the original recipient’s single-payment reference and registered aliases. Unresolved contracts or incomplete lookups suppress the copy action without exposing private evidence. Exchange verifies its own handoff permission again. A single-payment conflict during batch preparation maps to HTTP 409.

## 12.2.4 Recovery and action visibility

- An expired or unverifiable index marks authorized summaries as `stale`. A decoration failure marks that source `unavailable` for the page and suppresses the next cursor. Both states clear the affected rows' `actions` while retaining the last audit `action`. Notifications still read source records.
- A cancelled refresh retains the last good snapshot. Only the failure marker can outlive cancellation, for up to two seconds and only for the same run. A successful refresh restores the source. Background comparisons use a private copy, skip stale sources and can persist timeout diagnostics separately.
- Detail adapters must return the requested source and ID. Without a dedicated adapter, a stale authorized row triggers a fresh scope check and a single-ID source lookup. Index-only records remain read-only while stale. A missing or forbidden row does not trigger a broader search.
- The welfare `handoff` action controls display of individual delivery instructions. It grants no write access. The server checks batch membership by source and ID. A merged reservation blocks standalone delivery. Any past batch membership prevents reverting the original approval. Cancellation reversals remain independent. Older snapshots require a refresh before showing actions that require an unlinked contract.

## 12.2.3 Merged settlements

After authorizing the list or detail, the HTTP layer checks cancellation requests in one lookup keyed by source and ID. A merged welfare or exchange order can still have its cancellation refused. The action to approve a separate cancellation is removed. Lookup errors fail the request. No other batch items are exposed to specialists. The owner module repeats the check inside the transaction.

Only a site administrator can [resolve batches](welfare.en.md#batch-lookup) for older items, other pages or direct links.

## 12.2.2 Approval consistency

- Identify a request by source and ID. Lists, counts and detail reads respect the current account, corporation, membership and case kind. A compensation-only grant allows only corporation and PvP loss cases for that corporation. Other corporations retain their own scopes. A personal request alone grants no management access.
- Badges count matching source requests. A batch can represent multiple requests in one row. An approved welfare request awaiting delivery may also have a review history. Reversal changes the active queue without erasing the audit trail.
- Redemption search uses the recipient's character name. Authorization still checks the account and recipient ID. Order creation and the latest processing action use separate timestamps. Closed requests no longer match an obsolete waiting-contract status. Delivery evidence is retained.
- The personal history filter uses manual processing events for welfare and redemption, and the latest review or reversal for corporation loans. Withdrawing one's own request does not count as a review. Automatic checks remain in the timeline.
- Startup and account rollout rules still apply. Current queue, history, processing attribution and actions are evaluated separately. The source modules authorize and perform all writes.

Administrators review [possible duplicate payments](welfare.en.md#duplicate-check) in the merged contract detail. Candidates stay out of the approval index. Copying rechecks the welfare source and requires another review if the evidence changes.

The batch list and details use the [merged contract check](welfare.en.md#merged-contract-checks) supplied by welfare. An optional `contract_check` explains `waiting_contract` without changing queue membership. Awaiting acceptance remains in history. Only completed batches count as settled.

## Lists, details and refresh

- Only `submitted` corporation loans need review. Approved loans appear in history. Funding and repayments stay in lending. A reversed loan can return to review while retaining its history. The processed-by-me filter uses the latest reviewer or reversal actor. The full audit trail remains intact.
- The background scan runs only when approval is enabled. Reads use the sources until the first complete scan succeeds. A later successful pass recovers from a startup failure without a restart. After that, a failed scan retains the last published data and reports the source status. Refreshing one source cannot enable the index for all sources.
- `APPROVAL_INDEX_ACCOUNTS` governs both lists and index-backed details. Details check current source access on every request, independently of the list cache.
- Each full scan reserves a monotonically increasing start time per source in PostgreSQL. Only that scan can publish or mark its own failure. A concurrent single-order update invalidates an earlier scan. Reconciliation retains newer row versions and removes records absent from a complete snapshot. Avoid overlapping rebuilds by old and new binaries during rollout.

After a role or assignment change commits, the next request on the same process reloads the approval scope. Reads already in flight cannot repopulate the invalidated cache. Other processes retain their usual five-second cache lifetime. Reload an open page to see the change. Each source still authorizes its own writes.

With approval and exchange enabled, a committed order, withdrawal or cancellation decision triggers an index refresh for that order and invalidates the cached recipient scope. The refresh shares a lock with full reconciliation in the same process and has a one-second budget. If it fails, the host logs the order ID for diagnosis. Regular reconciliation runs every two minutes by default. The committed transaction stands and users should not resubmit it.

Filter menus search the options the current user can access. Selecting a match uses the existing `kind`, `corporation`, `status`, or `account` query parameter. Applicant options load on demand through `include_people=true`.

Deployed 2026-10-30: after a decision from approval details, the client refreshes the authorized source projection before reloading lists. Refresh directly rechecks current source access and is serialized with scheduled projection. A refresh failure does not undo the decision; the UI reports that the list is not yet synchronized. The endpoint changes no source decisions, payments or ledger entries. A real post-decision production display check is pending.

2026-10-21: Fixed redemptions missing from the unified index. Authorization scopes for sources without a corporation must serialize an explicit empty `corporation`; omitting it makes the SQL comparison evaluate to NULL and excludes valid bindings. Current administrator and account/recipient checks remain required. Normal redemptions stay in Fulfillment, cancellation requests in Pending, and terminal records in History. No migration, order rebuild, accounting, contract, or approval-rule change is required. See the [verification and release record](../history/exchange-approval-visibility-20261021.md).

2026-10-19: Exchange projections and source details include pack `units` and full order totals. Cancellation displays pack count; approval does not recalculate stock or coins. See [exchange](exchange.en.md).


2026-10-19: Capital approval details display and expand the source case's saved purchase evidence, including both parties, price, status, timestamps and every item. The center reuses welfare details without gaining access to members' private contract lists or copying evidence. See the [welfare guide](welfare.en.md).

## Batch reference repairs and contract progress (2026-10-18, Goose 95)

Goose 95 creates a welfare-private repair audit table and does not automatically renumber historical batches. Explicitly selected legacy batches may be repaired only after backup, pausing settlement writes, and rechecking current contract evidence and frozen sources. One transaction records the old/new references, operator, reason and timestamp and updates the canonical reference. Existing valid unaccepted or completed contracts retain their references. Amounts, source records/references, claims and completion counts remain unchanged. Each batch permits one repair and permanently retains its old reference.

The worker queries both the canonical reference and recorded alias, including the deterministic 50-character legacy title, then deduplicates by game contract ID. Multiple active contracts block completion. Current main recipient, current administrator issuer, amount, items, completion time and global claim validation remain required. Observed game contract IDs are saved for unaccepted and deleted/cancelled/rejected/failed evidence; an ID is not proof of payment. Source records and the batch are completed only in the original verified completion transaction.

Batch `delivery_status` supports `awaiting_acceptance`, `waiting_contract`, `contract_deleted`, `contract_cancelled`, `contract_rejected`, `contract_failed`, `contract_mismatch` and `multiple_contracts`; mixed evidence or unclassified errors omit this status. Awaiting acceptance appears in history; other incomplete states remain in fulfillment. The payment copy field uses the ungrouped integer `floor(isk_minor / 100)` without changing the frozen approved amount.

Repairs do not create or resend in-game contracts. Administrators still create missing deliveries using the current reference. If both references have active contracts, reconcile them to a single intended delivery before rechecking; never force completion. Goose 95 Down rejects existing repair records. Recovery must preserve aliases/audit and run an alias-aware version; do not restore a Goose 94 binary, reset the sequence or overwrite the audit.


## Short contract settlement references (2026-10-18, Goose 94)

New records use `TYPE-YYYYMMDD-sequence`, for example `BATCH-20261018-000001`. EX, SRP, PVP, WF and BATCH share one non-cycling database bigint sequence; dates use UTC creation time. The sequence has at least six decimal digits and grows without truncation, giving a maximum reference length of 34 within EVE's 50-character title limit. References remain identifiers, not authorization: recipient, issuer, amounts, items and global contract claims retain their existing checks.

The migration changes only new generation, preserving existing records, numeric game contract IDs and UUID/GNV references. Retries, state changes and account merges never renumber records. For historical 51-character BATCH references, the Contract settlement ID field copies the exact first 50 characters accepted by the existing matcher; the complete stored reference remains unchanged. Other formats are not truncated. Goose 94 Down refuses once a short reference is saved; recovery must preserve the migration and sequence. Never reset the sequence or renumber records without the explicit Goose 95 repair procedure above. The Goose 41/57 UUID formats below describe historical behavior.


The unified index also stores the current member-account scope required by source authorization. Compensation officers are therefore filtered by both corporation and current membership. For P2 verification, set `APPROVAL_DUAL_READ=true` temporarily; the server runs the legacy aggregation in the background with the same authorization, filters, and cursor and records drift. At most four comparisons run concurrently; excess work is skipped with a reason, and legacy failures are recorded as `legacy_error`. Disable it after acceptance.

## Unified read model (released)

The P1 implementation adds the approval-owned `approval_items` list index and `approval_projection_runs` status table. Welfare, exchange, and loan register source snapshots; the index stores only list summaries, buckets, history visibility, processed actor, and source versions. Details, decisions, contracts, and accounting still go back to the owning source. Source adapters now declare operation, filter, and detail-component capabilities; the host validates the registration contract at startup and returns capability metadata in context. List responses also expose `source_status`, `summary_version`, `detail_kind`, and `stale`; stale projections remain visible with a sync indicator. The frontend resolves details through a capability registry and falls back to a generic summary for an unknown source. An `IndexOnly` source may provide a snapshot before it has a legacy fan-out query; legacy fallback marks it unavailable safely. Goose 77 adds `approval_dual_read_diffs`; Goose 78 adds `approval_items.action` for the latest source action. Diagnostics persist filter, field reason, source, and version coordinates without source payloads. `APPROVAL_INDEX_ACCOUNTS` enables per-account index gray rollout; `APPROVAL_DUAL_READ` is off after administrator acceptance. Migrations run from `migrations/00074_approval_items.sql` through `migrations/00078_approval_item_action.sql`.

The 2026-10-10 r23 production acceptance covered Pending, Fulfillment, Exceptions, and Processed with a real administrator session and recorded no unexplained dual-read differences. Welfare growth/activity rows preserve the source `reward/0` contract and history timestamps use source audit time. The dual-read flag was disabled after acceptance; all three projections remain fresh.

Released in `v0.1.0-approval-detail-fast-20261010-r1/r2`: welfare and exchange details use source-owned single-record adapters; loan and future sources without a private adapter use a single `approval_items` row. This skips the full queue query, bucket counts, pagination and member-scope construction. The source still owns object authorization, presentation enrichment and decision checks. The detail component preloads on hover/focus and first reuses the selected list-row summary, then replaces it with the complete response. Production detail requests measured 267–306 ms.

Released in `v0.1.0-contract-batch-recipient-name-20261003` (2026-10-03): batch details now display the current main character's name as the contract recipient. The backend continues to verify contracts by character ID, while legacy batches with multiple stored character IDs no longer expose those IDs in the recipient display field.

Batch references can exceed EVE's 50-character contract-title limit. Synchronization accepts the deterministic 50-character prefix that EVE persists while continuing to require the main recipient, issuer, exact amount, and complete item match; contract ownership and delivery checks remain unchanged.

Once a batch contract is synchronized and is waiting for the main character to accept it, the API exposes `delivery_status=awaiting_acceptance`. The batch moves from Fulfillment to Processed like a single contract and shows the waiting status; unsynchronized or mismatched batches remain in their normal pending or exception view.
Source records remain hidden from the ordinary queue for the lifetime of their batch, so moving the batch row to Processed cannot show the same records again.
The batch row also follows the active tab's column layout, so Processed does not get an extra selection cell that shifts the remaining fields.

Released in `v0.1.0-approval-main-recipient-20260930` (2026-09-30): after records from multiple characters under one Seat account are merged, the in-game contract recipient is always that account's main character. Batch settlements appear as rows in the main Fulfillment table instead of a separate batch card. The first data column shows the batch type and batch number; the second shows the main account name, without repeating an in-game contract number. The source records represented by an active batch are hidden from that same table to avoid duplicates. Opening a batch row shows its progress and provides copy controls for the contract recipient character ID, the whole-ISK amount, the settlement reference, and any generated in-game contract ID. Existing contract verification and retry rules remain unchanged.

Local update (2026-09-28): the first load now requests only the active view instead of prefetching the other three views concurrently. A tab is still prefetched on focus/hover, while the active page and next page use short-lived cache entries. Previous rows remain visible while a changed filter is loading; authorization and source-error reporting are unchanged.

Released (2026-09-27): the approval time column is now a clickable header with an arrow showing the active direction; the direction is bound to the keyset cursor. Production is on `v0.1.0-approval-sorting-20260927`; no migration was required.

Fixed (2026-09-28): ID-sort pagination validates an ID cursor without requiring a timestamp. A delivered contract awaiting member acceptance (`awaiting_acceptance`) no longer appears in “Pending delivery”; it remains in “Processed” with its waiting status.

Local change pending release (2026-09-25): pending corporation/PVP reimbursements show their saved assessed amount, explicitly labeled as an appraisal. Cases awaiting an assessment say so. After approval, the queue shows the frozen `award_minor`. The original welfare approval endpoint rejects per-account period-cap overruns; the approval center does not own a separate quota ledger.

Locally implemented activity benefits (`activity_<id>`) enter the existing read-only welfare queue; the `activity` filter groups those projects. Welfare retains approval, cancellation, delivery, image access and authorization. The center stores no copy of applications or evidence. See the [welfare guide](welfare.en.md). This extension is not yet deployed.

> Status index (2026-09-23): this business capability is deployed; remaining extensions and live verification gaps are tracked in the [backlog](../backlog.md). See [current project status](../project-status.md) for versions. Dated/Goose introduction notes describe their historical stage, not today’s release state. Apply current repository migrations, not only the initial module version.

Implemented on 2026-09-21 and deployed with `v0.1.0-workspace-alliance-pap-20260922`; that release added no migration; see project status for the current production migration version. Production MODULES now includes approval, so administrators see the workspace review queue.

## Access and ownership

Enable approval in MODULES alongside the required welfare/exchange sources. /approvals is shown after the workspace only when the current account can manage a source. approval.self is an authenticated host capability, not an assignable management grant. Welfare retains corporation.welfare and current valid member scope; exchange requires the current site administrator flag and a recipient still bound to the order owner. Lists, counts and details recheck access. Ordinary members cannot access management data. Administrators cannot review their own applications or cancellation requests; the original exchange decision service enforces this too.

The workspace review queue and the Approval center menu use the same approval context. Site administrators and officers who can manage a review source see up to five items from the selected category. Links open the protected item details, where the source continues to enforce permissions and record scope. See the [workspace page](../ui/workspace.md) for release status.

Member filters use account IDs and main character names. Multi-character eligibility and account-merge history remain owned by the source modules.

## Workflow

The Amount / items column reads frozen source snapshots. Welfare shows ISK, shell coins, and a ship/item name-and-quantity summary; exchange shows the coin cost alongside the frozen reward contents. It lists at most two physical lines and counts the remainder. Appraised value is not presented as a paid amount, and currencies are not combined.

Four views: To review, Fulfillment, Exceptions, and Processed. Information requests have a separate filter and do not inflate actionable review counts. Normal redemptions gain no new approval stage. Contract synchronization, missing items awaiting sync, and acceptance are normal progress. Mismatches, multiple matches, conflicting claims, unverified issuers, unavailable evidence and incomplete snapshots are exceptions.

Processed shows one row per source record with its latest handling action and current state. Details retain the full original audit. Approved welfare records awaiting delivery can also remain in fulfillment. Approved corporation loans appear only in history. Handled by me includes the current actor's manual actions and excludes automated verification. Own records are excluded from actionable queues/counts and are read-only in authorized management details. Legacy coin-only growth awards still need explicit payment confirmation.

Batch settlement accepts at most 100 records per idempotent request. A batch may contain records from one Seat account group only; multiple EVE characters under that account can be merged, while cross-account selections are rejected by both the UI and API. Goose 57 freezes the aggregate ISK/item snapshot and creates a `BATCH-YYYYMMDD-000001` reference. The administrator creates one in-game item exchange contract for that account's main character with that reference; River then verifies the recipient ID, issuer, whole-ISK amount, item multiset, and completion state before updating all batch entries in one transaction. Legacy batches that stored multiple character IDs are resolved against the current main character at settlement time. Records containing Guoke coins remain on the original single-record flow, and older batches keep their per-item compatibility path. Missing contract evidence or item details keeps the batch pending for a later scan; once the contract is synchronized and only acceptance remains, the API exposes `delivery_status=awaiting_acceptance` and the approval center shows the batch in Processed with the waiting status. The base release is `v0.1.0-contract-batch-merged-20260930`; the classification fix is `v0.1.0-contract-batch-approval-history-20261003`, with no new migration. The [original contract check](welfare.en.md#rechecking-the-original-batch-contract) was released on 2026-12-25. Changing the main character does not redirect an already verified single-recipient contract awaiting acceptance.

Source pages retain personal records, applications, withdrawal, supplementary evidence, cancellation requests and configuration. Management queues/actions move to the center when enabled. Direct coin grants, grant reversal and historical benefit registration retain their original entry points. No evidence, history, eligibility or ledger is deleted. Existing management UI remains as a compatibility fallback when approval is disabled; backend self-review restrictions remain active.

Details reuse welfare CaseView, exchange cancellation forms and contract copy components. Commands still use the original welfare and exchange endpoints with CSRF, current authorization, optimistic versions, idempotency keys and transaction locks. Successful actions invalidate both source caches and center counts. The center cannot force fulfillment or bypass contract checks. Deep links use /approvals?source=welfare&id=123 (or exchange); closing preserves filters and the cursor. Disabled sources and revoked scopes fail closed.

Released in `v0.1.0-approval-navigation-prefetch-20260925`: after the first complete authorized workbench list, other categories are prefetched in sequence; the approval center also prefetches the next page using the current filters and server cursor. Background reads require confirmed source access and no unavailable source. Every read still passes server authorization, while the 30-second client cache is invalidated by manual refresh and business actions. API, approval states, and database are unchanged.

## API and query model

Read-only endpoints: GET /api/v1/approval/context, GET /api/v1/approval/items, GET /api/v1/approval/items/{source}/{id}. Context provides allowed, sources, capabilities, corporations, people and unavailable. Capabilities describe approval, rejection, cancellation review, fulfillment, batch settlement, filters and `detail_kind`; they drive list/detail registration and never grant write access. The default context skips the applicant name projection, while `?include_people=true` loads people for the advanced applicant filter. List responses also expose `source_status` and item-level `summary_version`, `detail_kind`, `source_status` and `stale`, so a delayed projection is visible without hiding its indexed rows. List filters: view, sort, kind, corporation, account, q, status, from, until, mine and cursor. `sort` accepts `time_asc`/`time_desc` (application/processing time) or `id_asc`/`id_desc` (record number); when omitted, active views default to oldest application first and Processed defaults to newest processing first. Dates are RFC3339 with inclusive from / exclusive until; the UI explicitly uses UTC for date filters. Search covers IDs, settlement references, recipients and titles; select account nicknames in the member filter. Exchange has no historical corporation scope and is excluded when a corporation filter is selected.

The context and list handlers emit `duration_ms` observations without account IDs, search terms or payloads, and identify indexed reads and applicant-filter loading. Source-level timing events additionally record the `access`, `people`, `query`, `index`, and `names` stages, source, success/failure, allowed state, and row count. Compare p50/p95 across the same view and data set before drawing a performance conclusion; a single request is not an acceptance result.

The context and indexed list reuse a five-second authorization-scope snapshot by site account and source, avoiding duplicate member/binding reads during the initial page load. A source with an explicit `IndexAccess` receives a separate index cache key. Details and all writes bypass this cache and reauthorize object scope, versions, and self-review rules in the owning source.

Source-private SQL authorizes and filters before selecting at most 31 candidates. Shared reviewqueue contains projection/keyset utilities but no business table references. Host adapters inject services; approval never imports another module's store. Active views use application time, Processed uses processing time, and both time and record number can be ordered in either direction. Merge returns at most 30 records with source tie-breakers. A global tuple cursor bound to actor, filters and sort is applied identically to every source. Stable records are neither skipped nor duplicated; live status changes can reposition records, so refresh the first page for current work. Both read paths populate `applicant` with the authorized account's nickname only. Missing nicknames and lookup errors yield an empty string without affecting records, counts or the searchable `recipient` field. The list shows a dash. Details show the receiving character. Batch nicknames come from the [welfare list](welfare.en.md).

Per-source counts and page use one SQL snapshot. All reads are local; no ESI fetches or duplicate approval/ledger state are created. Source failure reports unavailable and incomplete totals instead of zero. Remaining records can be viewed, but pagination pauses until recovery. Visible tabs refresh about every 30 seconds; background polling is disabled.

Reward item names in exchange orders are presentation enrichment. The indexed approval list uses names already present in the frozen snapshot, plus type IDs, quantities, and redemption amount; it does not call the SDE name service per row. A temporary SDE outage therefore cannot delay the list or mark the exchange source unavailable. Details and source pages may still enrich names when needed.

The pending local read optimization fetches current corporation-member authorizations in one database query while still checking each character's owner hash, state, expiry, and corporation. Welfare item and solar-system names are projected once per result page; case and evidence content are unchanged. The UI still requests the management queue only after access context allows it, and both server endpoints authorize independently. This adds no migration, configuration, or permission change. Local timings do not establish production performance until deployment.

## Validation and limits

Database tests cover scope, self-exclusion, exchange cancellation self-review refusal and idempotency, classification and approved-but-unfulfilled history. Aggregation tests cover tied cross-source pagination, filter-bound cursors, source failures and unknown sources. Browser checks cover shared forms, cancellation confirmation, member access denial, pagination/deep links, source-page consolidation, bilingual layouts and 320/375/1440px.

No real member review, refund or game contract has been performed for validation. Existing real-game fulfillment limitations remain documented in [welfare](welfare.en.md) and [exchange](exchange.en.md). Bulk review, multi-stage approval, automatic approval and general notifications are out of scope; the dedicated QQ pending-review reminders are described below.
> Local update (2026-09-28): approval source access, context, and queue reads now run in parallel. Source isolation, merged sorting, and unavailable-source markers are unchanged. The UI loads only the active view and keeps hover/focus and next-page prefetching.
New approval sources should follow the [approval source integration template](approval-source-template.en.md) for capabilities, snapshots, permissions and event summaries, and reuse `internal/platform/reviewqueue/testfixture` for index-only, version-protection, source-failure and source-owned authorization tests.
Use `journalctl -u glorynavy --since '1 hour ago' -o cat | node scripts/approval-timing-report.mjs` to aggregate samples by source, stage, and indexed/legacy path. The report contains sample count, p50, p95, and max duration only; it does not read or print accounts, search terms, or payloads.

The 2026-10-10 two-hour production window contained 15 indexed-list samples: index-stage p50 15 ms and p95 23 ms; pending-list p50 243 ms and p95 292 ms. Dual-read is still disabled, so no same-dataset legacy baseline exists; this window is observational evidence rather than the P3 performance acceptance.
Sources may provide `ContextAccess` so the initial shell reads only source/corporation permission and defers the full member-account scope until applicant filters are opened; `IndexAccess` remains isolated when the indexed scope differs. The five-second cache is never used by detail or write paths.

## QQ pending-review notifications (2026-10-17)

The host injects read-only `PendingNotificationKeys` into community's River notifier. It traverses all pending source pages with current authorization, excludes the actor's own applications and items without review actions, and returns hashes of source, record and phase only. Neither the projection nor the scope cache is used; a source failure never becomes a false empty queue. Community owns group settings, receipts and sends; original modules retain decisions. See [NapCat integration](qq-onebot.en.md) for deduplication and failure semantics.

The reminder module receives live `PendingNotificationKeys` through the host, never using stale index counts to send mail. Delivery state stays outside approval. See [Reminders](reminder.en.md).
# Decision reversion (deployed 2026-10-30)

Authorized non-applicants can return eligible welfare and loan approvals or rejections to review with a reason. Original decisions, welfare quota and contract evidence remain auditable. Welfare cancellation decisions can be reopened when unpaid and the original entitlements can be reclaimed. Rejected exchange cancellation requests can be reopened; refunded orders and welfare cases in settlement batches cannot be reverted. The operator must confirm that payment did not occur and related contracts were cancelled; known active or completed contracts block reversion. Cached absence does not establish nonpayment. Loans with recorded payment intents or funding cannot be reverted; unrecorded game contracts require manual checks. Completed payouts and refunds are not undone. Goose 116 prevents downgrade once reversion history exists.

# Official QQ bot

Admission checks the verification message and all answers. Pending applications whose QQ number or profile version is outdated are excluded before counting matches. Only a single valid application for this group may match. A pending membership check continues to use the original join request and member identity.

After a QQ number change, both views report applications and bindings from the previous profile version as expired. A new request releases only that user's stale binding in that group. The original application keeps the member identifier and binding time. This does not remove a group member.

## Member admission requests (9.9, locally tested)

[Phase 9.12.3](../ui/member-integration-9123.md) aligns status queries for applicants and administrators. Unused codes expire after 15 minutes. A request already received by SeAT can still wait for corporation membership. Changing the profile's QQ number invalidates pending codes and requests waiting for membership. The administrator list filters by effective status before applying the result limit. Reading a request preserves the original audit record.

Signed-in members use `community.group.apply` to list enabled groups, read their own latest request and apply. If no application exists, `GET /api/v1/community/qq/group/application` returns HTTP 200 with `data: null`. Submissions still require a valid origin, CSRF token, account QQ number and enabled target group. Group settings and the list of all applications require administrator access through `community.group.manage`. Creating an application code leaves admission pending until the bot event and corporation checks succeed.

The official QQ structure group notifier is separate from legacy OneBot notices, uses bot-scoped group OpenIDs and independent receipts, and is disabled by default on migration. Proactive messaging must be permitted by both the platform and target group. See the [reminder guide](reminder.zh-CN.md) for deployment and rollback status.

The in-site Reminders configuration and delivery history have been deployed; validation status is tracked in [project status](../project-status.md).

Deployed on 2026-11-04: structure group notifications use native Markdown and fall back to plain text only on a definite native-Markdown permission rejection; uncertain sends are not retried. The bot needs proactive native-Markdown permission and real group delivery remains unverified. Other group messages, including fleet announcements, keep their existing path.

Deployed on 2026-11-05: structure group notifications return to plain text. Uncertain sends are not retried.

> WebSocket migration deployed on 2026-10-29: inbound events use WebSocket and the previous official HTTP callback returns 410. The bot remains disabled by default. Configure WebSocket reception and the application server's egress IP in the QQ platform. A database session lock limits consumers to one instance. Resume is attempted within the same process; a restart or rejected resume may miss offline events. Group applications can be reconciled through the existing sync endpoint. The default intent is group and C2C (1<<25); set `QQ_BOT_WS_MEMBER_EVENTS=true` and restart only after group-member permission is granted. Real binding and reply have been verified; group approval remains unverified.

Updated 2026-10-28. [中文](qq-official.zh-CN.md). The user requested a switch from NapCat back to the official Bot API. This change is deployed with the official bot disabled by default; see [project status](../project-status.md).

## Configuration and binding

Administrators configure AppID, API origin, write-only App Secret, enabled state and callback URL at `/community`. Production API: `https://api.bot.qq.com`. The callback is `https://<SITE_HOST>/api/v1/community/qq/official/webhook`, displayed using the current site origin. Permissions and event subscriptions must be granted to the application. Standalone group codes require `GROUP_MESSAGE_CREATE`; group mentions and direct messages remain supported. A successful handshake does not establish permission for proactive or Markdown messages.

Secrets remain encrypted and are never returned or logged. An empty secret retains the saved value only for the same AppID. Disabling retains credentials; enabling a changed AppID requires a new secret. Writes require the current revision; 409 preserves the draft until an explicit reload. Changing AppID invalidates QQ confirmations and unused codes and removes current official OpenID mappings, retaining historical events/confirmations and OneBot evidence. Rebinding is required. Group OpenIDs are application-scoped and cannot be converted from numeric group IDs. Historical admission endpoints require actual platform permissions/events and separate live validation.

Members enter their QQ contact and generate a single-use code on their account page, valid for ten minutes. Send the complete eight-character code to the bot. Ordinary group messages can be used without mentioning the bot when that event is granted and subscribed. Unrelated group chat is ignored without content storage or replies. The legacy mention form is `@bot 绑定 CODE`; direct messages also remain supported.

Official callbacks expose OpenIDs, not numeric QQ numbers. Binding proves the relationship between the code holder's official bot identity and the site account; it does not verify the manually supplied number. Historical OneBot numeric bindings do not become official proofs. Changing contact details invalidates old confirmation.

Publication rechecks the enabled configuration and exact verified AppID/secret/API snapshot under a shared configuration lock. Event/identity locks serialize replay and ownership, and the host's active-account lock blocks late writes after account merges. Codes, versions, identity ownership, confirmation and event hashes commit atomically. Passive replies use the source message ID and are not automatically retried.

## Group admission

An administrator enables admission for a bot-scoped group OpenID received by the current bot. Production supports first-time linking through admission. The first live admission is pending verification. See the [release record](../history/qq-first-binding-release-20261124.md).

Current flow (Goose 120). Applicants save their QQ number in My Characters, generate an admission code, and enter it in the desired QQ group's join request or review answer within 15 minutes. They can apply before joining the corporation. See the [release record](../history/qq-join-after-corp-release-20261126.md).

Administrators can save a `https://qm.qq.com/q/…` invite link shared from each QQ group's profile. Members can choose **Open QQ to request to join** after generating a code, then paste it into the join verification field. Goose 118 adds the optional link field with an empty initial value for existing groups.

A verified request waits for corporation membership while it remains pending in QQ, even after the admission code expires. While there are active applications, the background worker checks the pending list every minute. SEAT approves the request automatically when its synced EVE data confirms membership in a configured corporation. It can approve immediately when membership is already confirmed.

Before approval, the server rechecks the bot configuration, group, corporation membership, profile version, and applicant OpenID. An existing QQ link must match. Once approval starts, a first-time applicant's OpenID is reserved until the matching member-join event rechecks eligibility and completes the link. Repeated events and administrator reconciliation are idempotent. Changing the AppID expires unfinished applications and retains their history.

Goose 120 adds `waiting_membership`. A successful, complete pending-list read can close a waiting application whose request has disappeared, allowing the applicant to reapply. The migration cannot be downgraded while applications are waiting for membership.

## Migration and compatibility

Goose 109 adds enabled (default false) and revision to official settings. It preserves old credentials without enabling them, disables OneBot and its approval-group switches, and invalidates OneBot confirmations and unused codes. Numeric bindings, groups, events and delivery receipts remain as history. Retired management routes retain session/current-administrator/CSRF checks and return 410; the old public webhook also returns 410. Old pages cannot reactivate the transport.

Historical queue handlers remain registered, but disabled OneBot settings prevent scanning or sending approval messages. QQ approval reminders are not automatically resumed, and game-mail reminders remain unchanged. The structure group notifier is separately enabled; Markdown member mentions and QQ approval reminders still require permission-aware follow-up work. Prior NapCat acceptance is not official-bot acceptance.

Down rejects configured official installations or official bindings; only blank unused development installations may remove the new fields. Do not run older code that ignores configuration versions, identity sources or receipts. This change does not log into a personal QQ account, start NapCat or delete history.

References: [access credentials](https://bot.q.qq.com/wiki/develop/api-v2/dev-prepare/access-token.html), [message rules](https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/overview.html). Token lifetimes accept numeric and string values; string `7200` no longer falls back to 60 seconds. Credential/cache snapshots change together; HTTP redirects are refused.

Unsigned validation accepts a canonical positive decimal timestamp and a nonempty challenge up to 1024 bytes, rejecting challenges starting with a JSON object. It cannot be used to sign normal event JSON. Callbacks must contain exactly one JSON document.

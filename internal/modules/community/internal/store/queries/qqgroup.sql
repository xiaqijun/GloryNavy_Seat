-- name: InsertQQGroupApplication :one
INSERT INTO community_qq_group_applications(user_id,group_openid,qq_number,qq_version,code_hash,status,expires_at)
VALUES($1,$2,$3,$4,$5,'pending',$6)
RETURNING id,group_openid,qq_number,qq_version,status,created_at,expires_at;

-- name: LockActiveQQGroupApplication :one
SELECT id,user_id,group_openid,qq_number,qq_version,code_hash,status,member_openid,join_request_id,
 failure_reason,created_at,expires_at,approved_at,bound_at,updated_at
FROM community_qq_group_applications
WHERE user_id=$1 AND group_openid=$2 AND status IN ('pending','waiting_membership','approving','approved','bound')
ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

-- name: LatestQQGroupApplication :one
SELECT id,user_id,group_openid,qq_number,qq_version,code_hash,status,member_openid,join_request_id,
 failure_reason,created_at,expires_at,approved_at,bound_at,updated_at
FROM community_qq_group_applications
WHERE user_id=$1
ORDER BY created_at DESC LIMIT 1;

-- name: LockQQGroupApplication :one
SELECT id,user_id,group_openid,qq_number,qq_version,code_hash,status,member_openid,join_request_id,
 failure_reason,created_at,expires_at,approved_at,bound_at,updated_at
FROM community_qq_group_applications WHERE id=$1 FOR UPDATE;

-- name: MarkQQGroupApplicationApproving :exec
UPDATE community_qq_group_applications
SET status='approving',member_openid=$2,join_request_id=$3,updated_at=now(),
    expires_at=CASE WHEN status='waiting_membership' THEN now()+interval '15 minutes' ELSE expires_at END
WHERE id=$1 AND status IN ('pending','waiting_membership');

-- name: MarkQQGroupApplicationApproved :exec
UPDATE community_qq_group_applications
SET status='approved',approved_at=now(),failure_reason=NULL,updated_at=now()
WHERE id=$1 AND status='approving';

-- name: MarkQQGroupApplicationFailed :exec
UPDATE community_qq_group_applications
SET status='failed',failure_reason=$2,updated_at=now()
WHERE id=$1 AND status IN ('approving','pending');

-- name: MarkQQGroupApplicationRejected :exec
UPDATE community_qq_group_applications
SET status='rejected',failure_reason=$2,updated_at=now()
WHERE id=$1 AND status IN ('pending','approving');

-- name: ListQQGroupApplications :many
WITH applications AS (
 SELECT a.id,a.user_id,a.group_openid,a.qq_number,a.qq_version,
  CASE
   WHEN a.status='pending' AND a.expires_at<=now() THEN 'expired'
   WHEN a.status IN ('pending','waiting_membership','approving','approved','bound') AND a.qq_version<>p.qq_version THEN 'expired'
   ELSE a.status
  END::text AS status,
  a.member_openid,a.join_request_id,a.failure_reason,a.created_at,a.expires_at,a.approved_at,a.bound_at,a.updated_at
 FROM community_qq_group_applications a JOIN community_profiles p ON p.user_id=a.user_id
 WHERE ($1::text='' OR a.group_openid=$1)
)
SELECT * FROM applications
WHERE ($2::text='' OR status=$2)
ORDER BY created_at DESC,id DESC LIMIT $3;

-- name: FindQQGroupApplicationByMember :one
SELECT id,user_id,group_openid,qq_number,qq_version,code_hash,status,member_openid,join_request_id,
 failure_reason,created_at,expires_at,approved_at,bound_at,updated_at
FROM community_qq_group_applications
WHERE group_openid=$1 AND member_openid=$2 AND status='approved'
ORDER BY updated_at DESC LIMIT 1 FOR UPDATE;

-- name: InsertQQGroupBinding :exec
INSERT INTO community_qq_group_bindings(user_id,group_openid,member_openid,qq_number,application_id)
VALUES($1,$2,$3,$4,$5)
ON CONFLICT(group_openid,member_openid) DO UPDATE SET user_id=EXCLUDED.user_id,qq_number=EXCLUDED.qq_number,application_id=EXCLUDED.application_id,bound_at=now();

-- name: MarkQQGroupApplicationBound :exec
UPDATE community_qq_group_applications
SET status='bound',bound_at=now(),updated_at=now()
WHERE id=$1 AND status='approved';

-- name: ExpireQQGroupApplications :exec
UPDATE community_qq_group_applications SET status='expired',updated_at=now()
WHERE status IN ('pending','approving') AND expires_at<=now();

-- name: QQGroupSettingsInitialized :one
SELECT EXISTS(SELECT 1 FROM community_qq_group_settings_meta WHERE id=true);

-- name: ListQQGroupSettings :many
SELECT group_openid,label,enabled,created_at,updated_at,join_url
FROM community_qq_group_settings
ORDER BY created_at ASC, group_openid ASC;

-- name: ReplaceQQGroupSettings :exec
DELETE FROM community_qq_group_settings;

-- name: InsertQQGroupSetting :exec
INSERT INTO community_qq_group_settings(group_openid,label,enabled,join_url)
VALUES($1,$2,$3,$4);

-- name: MarkQQGroupSettingsInitialized :exec
INSERT INTO community_qq_group_settings_meta(id,updated_at) VALUES(true,now())
ON CONFLICT(id) DO UPDATE SET updated_at=EXCLUDED.updated_at;

-- name: QQBotSettingsInitialized :one
SELECT EXISTS(SELECT 1 FROM community_qq_bot_settings WHERE id=true);

-- name: GetQQBotSettings :one
SELECT app_id,api_base,secret_ciphertext,created_at,updated_at,enabled,revision
FROM community_qq_bot_settings
WHERE id=true;

-- name: UpsertQQBotSettings :exec
INSERT INTO community_qq_bot_settings(id,app_id,api_base,secret_ciphertext,enabled,updated_at)
VALUES(true,$1,$2,$3,$4,now())
ON CONFLICT(id) DO UPDATE SET app_id=EXCLUDED.app_id,api_base=EXCLUDED.api_base,
 secret_ciphertext=EXCLUDED.secret_ciphertext,enabled=EXCLUDED.enabled,revision=community_qq_bot_settings.revision+1,updated_at=EXCLUDED.updated_at;

-- name: LockQQBotSettings :one
SELECT app_id,api_base,secret_ciphertext,enabled,revision FROM community_qq_bot_settings WHERE id=true FOR UPDATE;

-- name: ShareQQBotSettings :one
SELECT app_id,api_base,secret_ciphertext,enabled,revision FROM community_qq_bot_settings WHERE id=true FOR SHARE;

-- name: ResetOfficialQQIdentity :exec
WITH invalidated AS (
 UPDATE community_confirmations SET invalidated_at=now() WHERE platform='qq' AND invalidated_at IS NULL RETURNING user_id
), consumed AS (
 UPDATE community_qq_link_challenges SET used_at=now() WHERE used_at IS NULL RETURNING user_id
)
DELETE FROM community_qq_bindings;

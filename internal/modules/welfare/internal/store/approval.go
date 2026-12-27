package store

import (
	"context"

	"glorynavy.local/seat/internal/platform/reviewqueue"
)

// The latest handling event determines the action and ordering in all three
// reads (source, index and detail). "Mine" includes human handlers only.
const approvalDecisions = `action IN ('approve','reject','information','approve_cancel','reject_cancel','complete','release_coins','cancel','void','revert_approval','revert_cancel_review')`

// A withdrawal is still the latest history event. It does not turn the
// applicant into a handler, or displace an earlier reviewer.
const approvalHandler = approvalDecisions + ` AND (action<>'cancel' OR actor_id<>c.account_id)`

const latestApprovalEvent = ` LEFT JOIN LATERAL (
 SELECT created_at AS handled_at,action FROM welfare_audit WHERE case_id=c.id AND
 (` + approvalDecisions + ` OR action='delivery_check' AND result->>'state'='completed')
 ORDER BY created_at DESC,id DESC LIMIT 1
) t ON true `

const approvalHistory = `(t.handled_at IS NOT NULL OR c.state IN ('completed','cancelled','rejected','reversed') OR coalesce(c.detail->>'payment_status','')='awaiting_acceptance')`
const approvalMoment = `CASE WHEN ` + approvalHistory + ` THEN coalesce(t.handled_at,c.updated_at,c.created_at)
 ELSE coalesce((SELECT max(created_at) FROM welfare_audit WHERE case_id=c.id AND action IN ('apply','resubmit')),c.created_at) END`

func Approval(ctx context.Context, db DB, scope []byte, user string, f reviewqueue.Filter, p reviewqueue.Position, limit int) (reviewqueue.Page, error) {
	return reviewqueue.Read(ctx, db, `
 SELECT c.id,
 `+approvalMoment+` moment,
 CASE WHEN c.state IN ('submitted','cancel_requested','external') THEN 'pending'
 WHEN c.state='information' THEN 'information'
 WHEN c.state IN ('approved','executing') AND coalesce(c.detail->>'payment_status','')<>'awaiting_acceptance' THEN CASE WHEN coalesce(c.detail->>'payment_status','') IN ('multiple_contracts','mismatch','issuer_unverified','contract_claimed','contract_unavailable','evidence_unavailable','snapshot_required') THEN 'exceptions' ELSE 'fulfillment' END ELSE 'history' END bucket,
 `+approvalHistory+` history,
 CASE WHEN $10 AND EXISTS(SELECT 1 FROM welfare_audit WHERE case_id=c.id AND actor_id::text=$2 AND `+approvalHandler+`) THEN $2::text END processed_by,
 jsonb_build_object('id',c.id::text,'version',c.version::text,'account_id',c.account_id::text,'corporation_id',c.corporation_id::text,
 'kind',c.kind,'state',c.state,'status',CASE WHEN c.state IN ('completed','cancelled','rejected','reversed') AND c.detail->>'payment_status'='waiting_contract' THEN '' ELSE coalesce(c.detail->>'payment_status','') END,
 'recipient',coalesce(c.detail->>'character_name',''),
 'title',coalesce(nullif(c.detail->'rule'->>'project_name',''),c.detail->'loss_evidence'->>'ship_name',''),
 'reference',c.settlement_reference,'amount_minor',CASE WHEN starts_with(c.kind,'growth_') OR starts_with(c.kind,'activity_') THEN 0 ELSE c.award_minor END,'unit',CASE WHEN starts_with(c.kind,'growth_') OR starts_with(c.kind,'activity_') THEN 'reward' ELSE 'ISK' END,'action',coalesce(t.action,''),'actions','[]'::jsonb,
 'payload',jsonb_build_object('id',c.id::text,'reference',c.settlement_reference,'account_id',c.account_id::text,'corporation_id',c.corporation_id::text,'kind',c.kind,'state',c.state,'version',c.version::text,'detail',c.detail,'award_minor',c.award_minor,'claim_keys',c.claim_keys,'created_at',c.created_at,'updated_at',c.updated_at)) item
 FROM welfare_cases c `+latestApprovalEvent+`
 WHERE c.kind<>'grant' AND EXISTS(SELECT 1 FROM jsonb_array_elements($1::jsonb) s WHERE s->>'corporation'=c.corporation_id::text AND s->>'account'=c.account_id::text AND (coalesce(s->>'loss_only','false')<>'true' OR c.kind IN ('srp','solo')))
 `, scope, user, f, p, limit, "welfare")
}

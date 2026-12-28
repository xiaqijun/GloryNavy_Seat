package store

import (
	"context"
	"encoding/json"
	"math"
	"time"
)

// MemberCases matches Service.Read's owner branch, never its management branch.
// Grants are administrative ledger entries, not applications.
func MemberCases(ctx context.Context, db DB, actor string, before int64) ([]Case, error) {
	if before == 0 {
		before = math.MaxInt64
	}
	rows, err := db.Query(ctx, "SELECT "+cols+" FROM welfare_cases WHERE account_id=$1::uuid AND kind<>'grant' AND id<$2 ORDER BY id DESC LIMIT 51", actor, before)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []Case{}
	for rows.Next() {
		c, err := scan(rows)
		if err != nil {
			return nil, err
		}
		c.Keys = nil
		result = append(result, c)
	}
	return result, rows.Err()
}

type MemberEvent struct {
	ID            int64     `json:"case_id,string"`
	Action        string    `json:"action"`
	Note          string    `json:"note"`
	Mine          bool      `json:"mine"`
	At            time.Time `json:"created_at"`
	State         string    `json:"state,omitempty"`
	PaymentStatus string    `json:"payment_status,omitempty"`
}

// The dashboard only distinguishes direct withdrawals from cancellations.
// Do not project audit.result here, including on cases with many delivery polls.
func MemberCancellations(ctx context.Context, db DB, actor string, ids []int64) ([]MemberEvent, error) {
	result := []MemberEvent{}
	if len(ids) == 0 {
		return result, nil
	}
	rows, err := db.Query(ctx, `SELECT a.case_id,a.action,a.note,
        coalesce(a.actor_id IN (c.account_id,c.original_account_id),false),a.created_at
    FROM welfare_cases c JOIN welfare_audit a ON c.id=a.case_id
    WHERE c.account_id=$1::uuid AND c.id=ANY($2::bigint[]) AND c.kind<>'grant' AND a.action='cancel'
    ORDER BY a.created_at DESC,a.id DESC`, actor, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var event MemberEvent
		if err = rows.Scan(&event.ID, &event.Action, &event.Note, &event.Mine, &event.At); err != nil {
			return nil, err
		}
		result = append(result, event)
	}
	return result, rows.Err()
}

// Return the original submitted description, not the editable current text.
// Never include an audit snapshot, reviewer identifier or idempotency key.
func MemberEvents(ctx context.Context, db DB, actor string, ids []int64) ([]MemberEvent, error) {
	result := []MemberEvent{}
	if len(ids) == 0 {
		return result, nil
	}
	// Delivery polling writes complete audit snapshots. Keep the first event
	// of each run of equal observations, ignoring checked_at/version changes.
	// Human actions always break a run, including rejection and re-approval.
	// Extract the root once per matching row. OFFSET 0 prevents PostgreSQL
	// from inlining the expression and fetching/decompressing the TOAST value
	// for every path. Materialize only the small fields needed by the window.
	rows, err := db.Query(ctx, `WITH events AS MATERIALIZED (
    SELECT a.id,a.case_id,a.action,a.created_at,
        coalesce(a.actor_id IN (c.account_id,c.original_account_id),false) AS mine,
        CASE WHEN a.action='apply' THEN coalesce(nullif(r.snapshot #>> '{detail,description}',''),a.note,'') ELSE coalesce(a.note,'') END AS note,
        coalesce(r.snapshot->>'state','') AS state,
        coalesce(r.snapshot #>> '{detail,payment_status}','') AS payment_status,
        CASE WHEN a.action='delivery_check' THEN r.snapshot #>> '{detail,delivery,contract,id}' END AS contract_id,
        CASE WHEN a.action='delivery_check' THEN r.snapshot #>> '{detail,delivery,contract,status}' END AS contract_status
    FROM welfare_cases c JOIN welfare_audit a ON c.id=a.case_id
    CROSS JOIN LATERAL (SELECT a.result #> '{}' AS snapshot OFFSET 0) r
    WHERE c.account_id=$1::uuid AND a.case_id=ANY($2::bigint[]) AND c.kind<>'grant'
 ), changes AS (
    SELECT *, lag(CASE WHEN action='delivery_check' THEN ARRAY[state,payment_status,contract_id,contract_status] END)
        OVER (PARTITION BY case_id ORDER BY created_at,id) AS previous_check
    FROM events
 )
 SELECT case_id,action,note,mine,created_at,state,payment_status FROM changes
 WHERE action<>'delivery_check' OR previous_check IS DISTINCT FROM ARRAY[state,payment_status,contract_id,contract_status]
 ORDER BY created_at DESC,id DESC`, actor, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var e MemberEvent
		if err = rows.Scan(&e.ID, &e.Action, &e.Note, &e.Mine, &e.At, &e.State, &e.PaymentStatus); err != nil {
			return nil, err
		}
		result = append(result, e)
	}
	return result, rows.Err()
}

type MemberBatch struct {
	ContractRecipientID int64  `json:"contract_recipient_id,string,omitempty"`
	ContractCheck       string `json:"contract_check,omitempty"`
	Reference           string `json:"reference"`
	Status              string `json:"status"`
	Source              string `json:"source"`
	ID                  int64  `json:"id,string"`
	// Shared by the links of a single batch. The service verifies the lock
	// and current binding before publishing just the recipient ID.
	RecipientEvidence *SettlementBatch `json:"-"`
}

// Read the owner's frozen account group only, without the internal settlement
// queue, fulfillment instructions or other accounts' contract information.
func MemberBatches(ctx context.Context, db DB, actor string) ([]MemberBatch, error) {
	// The active-source index permits another attempt after terminal failure.
	// Prefer that active attempt. Keep a completed link for history, but never
	// reuse a stale waiting-for-acceptance message from a terminal item.
	rows, err := db.Query(ctx, `WITH current_items AS (
    SELECT DISTINCT ON (i.source,i.source_id)
        b.id AS batch_id,i.id,i.source,i.source_id,i.state,i.attempts,
        CASE WHEN i.state='completed' THEN '' ELSE i.last_error END AS last_error
    FROM welfare_contract_settlement_batches b
    JOIN welfare_contract_settlement_items i ON i.batch_id=b.id
    WHERE b.account_id=$1::uuid AND coalesce(b.settlement_reference,'')<>''
      AND b.state<>'failed' AND (i.state='completed' OR (b.state<>'completed'
          AND (i.state IN ('pending','processing') OR (i.state='failed' AND i.attempts<3))))
      AND (i.source='exchange' OR EXISTS (
          SELECT 1 FROM welfare_cases c WHERE c.id=i.source_id AND c.account_id=b.account_id AND c.kind<>'grant'
          AND c.state IN ('approved','executing','cancel_requested','completed')
      ))
    ORDER BY i.source,i.source_id,(i.state='completed'),b.id DESC
 )
 SELECT b.settlement_reference,b.total_count,b.state,b.contract_id,b.contract_recipient_id,b.recipient_ids,
    b.started_at IS NULL AND bool_and(i.state='pending' AND i.attempts=0 AND i.last_error='') AS unstarted,
    jsonb_agg(jsonb_build_object('source',i.source,'state',i.state,'last_error',i.last_error,'source_id',i.source_id::text) ORDER BY i.id)
 FROM current_items i JOIN welfare_contract_settlement_batches b ON b.id=i.batch_id
 GROUP BY b.id ORDER BY b.id DESC`, actor)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MemberBatch{}
	for rows.Next() {
		b := SettlementBatch{AccountID: actor}
		var unstarted bool
		var raw json.RawMessage
		if err = rows.Scan(&b.SettlementReference, &b.TotalCount, &b.State, &b.ContractID, &b.ContractRecipientID, &b.RecipientIDs, &unstarted, &raw); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(raw, &b.Entries); err != nil {
			return nil, err
		}
		b.DeliveryStatus, b.ContractCheck = SettlementProgress(b.TotalCount, b.Entries)
		link := MemberBatch{Reference: b.SettlementReference, Status: b.DeliveryStatus, ContractCheck: b.ContractCheck}
		if unstarted && b.State == "pending" && b.ContractID == nil && b.ContractRecipientID == nil && len(b.Entries) == b.TotalCount {
			// Nothing has been checked yet. Don't claim a search found nothing.
			link.Status = "waiting_contract"
		} else if b.ContractID != nil && *b.ContractID > 0 {
			// An observed contract with unresolved progress is not an empty search.
			if b.State == "pending" && link.Status == "" {
				link.Status = "contract_failed"
			}
			if b.ContractRecipientID != nil && len(b.Entries) == b.TotalCount {
				link.RecipientEvidence = &b
			}
		}
		for _, i := range b.Entries {
			link.Source, link.ID = i.Source, i.SourceID
			out = append(out, link)
		}
	}
	return out, rows.Err()
}

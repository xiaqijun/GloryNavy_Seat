package store

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"
)

// PaymentCandidateSnapshots filters before limiting, so unrelated recent contracts
// cannot crowd out a match. The personal cache and claims share one read snapshot.
func PaymentCandidateSnapshots(ctx context.Context, db DBTX, recipient int64, since time.Time, amountsMinor []int64, limit int) ([]json.RawMessage, error) {
	rows, err := db.Query(ctx, `
WITH amounts AS (
 SELECT candidate.isk
 FROM unnest($3::bigint[]) a(minor)
 CROSS JOIN LATERAL (VALUES (a.minor * 0.01), (floor(a.minor * 0.01)), (round(a.minor * 0.01))) candidate(isk)
 WHERE candidate.isk > 0 OR a.minor=0
), candidates AS (
 SELECT c.*, (c.payload->>'date_issued')::timestamptz AS issued
 FROM eve_contracts c
 WHERE c.owner_kind='character' AND c.owner_id=$1 AND c.in_scope
 AND c.contract_type='item_exchange' AND c.contract_id>0
 AND c.status IN ('outstanding','in_progress','finished_issuer','finished_contractor','finished')
 AND c.payload->>'assignee_id'=c.owner_id::text
 AND ((c.payload->>'acceptor_id')=c.owner_id::text
      OR (c.status<>'finished' AND coalesce(c.payload->>'acceptor_id','0')='0'))
 AND (c.payload->>'issuer_id')::bigint > 0 AND c.payload->>'issuer_id'<>c.owner_id::text
 AND (c.payload->>'price')::numeric=0
 AND coalesce((c.payload->>'reward')::numeric,0) IN (SELECT isk FROM amounts)
 AND (c.payload->>'date_issued')::timestamptz >= $2
 AND NOT EXISTS (SELECT 1 FROM eve_delivery_claims d WHERE d.contract_id=c.contract_id)
 ORDER BY issued DESC, c.contract_id DESC LIMIT $4
)
SELECT jsonb_build_object(
 'id',c.contract_id::text,'owner_kind',c.owner_kind,'owner_id',c.owner_id::text,
 'type',c.contract_type,'status',c.status,'checked_at',c.checked_at,'payload',c.payload,
 'items_ready',EXISTS(SELECT 1 FROM eve_contract_details d
   WHERE d.owner_kind=c.owner_kind AND d.owner_id=c.owner_id AND d.contract_id=c.contract_id
   AND d.part='items' AND d.state='ready'),
 'items',coalesce((SELECT jsonb_agg(jsonb_build_object(
   'record_id',i.record_id::text,'type_id',i.type_id::text,'quantity',i.quantity::text,
   'included',i.is_included,'singleton',i.is_singleton,'raw_quantity',i.raw_quantity::text) ORDER BY i.record_id)
   FROM eve_contract_items i
   WHERE i.owner_kind=c.owner_kind AND i.owner_id=c.owner_id AND i.contract_id=c.contract_id),'[]'::jsonb))
FROM candidates c ORDER BY c.issued DESC, c.contract_id DESC`, recipient, since, amountsMinor, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[json.RawMessage])
}

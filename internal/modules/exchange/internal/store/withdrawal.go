package store

import "context"

// HandoffSnapshot must not treat a missing delivery row as an already-started
// order ready to copy. Only read evidence for the version just authorized.
func HandoffSnapshot(ctx context.Context, db DBTX, id, version int64) (Delivery, error) {
	var d Delivery
	err := db.QueryRow(ctx, `SELECT d.started_at IS NOT NULL,
		coalesce(d.status,'evidence_unavailable'), coalesce(d.evidence,'[]'::jsonb)
		FROM exchange_redemptions r LEFT JOIN exchange_deliveries d ON d.order_id=r.id
		WHERE r.id=$1 AND r.version=$2`, id, version).Scan(&d.Started, &d.Status, &d.Evidence)
	return d, err
}

// Called only while holding the account and redemption locks. Repeated starts
// retain the first operator/time and do not alter contract evidence.
func StartDelivery(ctx context.Context, db DBTX, id int64, actor string) error {
	_, err := db.Exec(ctx, `INSERT INTO exchange_deliveries(order_id,started_at,started_by) VALUES($1,now(),$2)
 ON CONFLICT(order_id) DO UPDATE SET started_at=coalesce(exchange_deliveries.started_at,EXCLUDED.started_at),started_by=CASE WHEN exchange_deliveries.started_at IS NULL THEN EXCLUDED.started_by ELSE exchange_deliveries.started_by END`, id, actor)
	return err
}

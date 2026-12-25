package store

import "context"

func LockSettlementState(ctx context.Context, db DB, id int64) (string, error) {
	var state string
	err := db.QueryRow(ctx, "SELECT state FROM welfare_contract_settlement_batches WHERE id=$1 FOR UPDATE", id).Scan(&state)
	return state, err
}

// The worker lease can expire while evidence is being read. A stale worker
// must not overwrite the new worker's evidence or finalize a different lease.
func LockSettlementLease(ctx context.Context, db DB, b SettlementBatch) error {
	var id int64
	return db.QueryRow(ctx, `SELECT id FROM welfare_contract_settlement_batches
WHERE id=$1 AND version=$2 AND state='processing' AND account_id=$3 AND settlement_reference=$4
FOR UPDATE`, b.ID, b.Version, b.AccountID, b.SettlementReference).Scan(&id)
}

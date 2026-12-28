package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// A game contract may be visible in both parties' caches. The shared pool lock
// serializes this check with new payments, independent of the cache owner.
func HasPaymentContract(ctx context.Context, db DBTX, caseID, contractID int64) (bool, error) {
	var used bool
	err := db.QueryRow(ctx, `SELECT EXISTS(
		SELECT 1 FROM loan_payment_intents WHERE case_id=$1 AND contract_id=$2
	)`, caseID, contractID).Scan(&used)
	return used, err
}

// The frozen payment stores the Go Contract fields; older receipts may lack
// Completed. Do not choose an arbitrary timestamp when multiple receipts exist.
func FundingCompletion(ctx context.Context, db DBTX, caseID int64) (*string, error) {
	rows, err := db.Query(ctx, `SELECT CASE WHEN evidence ? 'Completed'
			THEN COALESCE(evidence->>'Completed','') END
		FROM loan_payment_intents WHERE case_id=$1 AND kind='disbursement' AND state='verified'
		LIMIT 2`, caseID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectExactlyOneRow(rows, pgx.RowTo[*string])
}

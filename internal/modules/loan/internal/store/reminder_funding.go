package store

import (
	"context"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Only an uncommitted approval can enter shared-pool disbursement. A
// pending payment record may represent funds already sent in game.
const fundingReminderEligible = `p.is_shared AND c.state='approved' AND c.funded_at IS NULL
 AND NOT EXISTS (SELECT 1 FROM loan_payment_intents m WHERE m.case_id=c.id)
 AND NOT EXISTS (SELECT 1 FROM loan_collateral_requests r WHERE r.case_id=c.id AND r.state='awaiting_delivery')
 AND NOT EXISTS (SELECT 1 FROM loan_collateral a WHERE a.case_id=c.id AND a.state='proposed')`

func FundingReminderKeys(ctx context.Context, db *pgxpool.Pool, account string, pools []int64) ([]string, error) {
	rows, err := db.Query(ctx, `SELECT c.id::text FROM loan_cases c JOIN loan_pools p ON p.id=c.pool_id
 WHERE c.pool_id=ANY($2::bigint[]) AND c.borrower_account_id<>$1 AND `+fundingReminderEligible, account, pools)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var k string
		if err = rows.Scan(&k); err != nil {
			return nil, err
		}
		out = append(out, k)
	}
	return out, rows.Err()
}

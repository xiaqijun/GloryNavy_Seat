package store

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5/pgxpool"
	"time"
)

// Both discovery and detail loading recheck the case: pending child rows
// can outlive the window for delivery or guarantee acceptance.
const guaranteeReminderEligible = `(
	(g.state='invited' AND c.state IN ('submitted','awaiting_acceptance'))
	OR (g.state IN ('called','disputed') AND c.state NOT IN ('cancelled','rejected','settled'))
)`

const collateralReminderEligible = `r.state='awaiting_delivery' AND c.state IN ('submitted','awaiting_acceptance','approved')`

// Partial repayments update the case without creating a new disbursement.
// Dated loans can be verified long after the game's contract completion time.
const loanResultTime = `CASE WHEN c.state='active' THEN COALESCE(
    (SELECT min(m.verified_at) FROM loan_payment_intents m
     WHERE m.case_id=c.id AND m.kind='disbursement' AND m.state='verified'),
    c.funded_at, c.updated_at)
    ELSE c.updated_at END`

// Discovery and rendering run in separate snapshots. Recheck the window and
// outstanding balance when rendering an already selected installment key.
func installmentReminderEligible(kind string) string {
	const outstanding = `c.state IN ('active','defaulted') AND i.state IN ('pending','partial','overdue')
 AND (i.principal_minor>i.paid_principal_minor OR i.interest_minor>i.paid_interest_minor)`
	if kind == "loan_overdue" {
		return outstanding + ` AND i.due_at < now()`
	}
	return outstanding + ` AND i.due_at BETWEEN now() AND now()+interval '3 days'`
}

// ReminderKeys returns only opaque references owned by this module.
func ReminderKeys(ctx context.Context, db *pgxpool.Pool, account, kind string, since time.Time) ([]string, error) {
	var query string
	switch kind {
	case "loan_result":
		query = `SELECT c.id::text||':'||c.state FROM loan_cases c
 WHERE c.borrower_account_id=$1 AND ` + loanResultTime + ` >= $2
 AND c.state IN ('awaiting_acceptance','approved','funding','active','settled','rejected','cancelled','defaulted','disputed')`
	case "guarantee_pending":
		query = `SELECT g.id::text||':'||g.state FROM loan_guarantees g JOIN loan_cases c ON c.id=g.case_id WHERE g.guarantor_account_id=$1 AND $2::timestamptz IS NOT NULL AND ` + guaranteeReminderEligible
	case "loan_due", "loan_overdue":
		query = `SELECT i.id::text||':'||i.due_at::text FROM loan_installments i JOIN loan_cases c ON c.id=i.case_id
 WHERE c.borrower_account_id=$1 AND $2::timestamptz IS NOT NULL AND ` + installmentReminderEligible(kind)
	case "collateral_pending":
		query = `SELECT r.id::text FROM loan_collateral_requests r JOIN loan_cases c ON c.id=r.case_id WHERE c.borrower_account_id=$1 AND $2::timestamptz IS NOT NULL AND ` + collateralReminderEligible
	case "contribution_result":
		query = `SELECT id::text FROM loan_contributions WHERE account_id=$1 AND state='funded' AND funded_at >= $2`
	default:
		return nil, errors.New("unsupported reminder source")
	}
	rows, err := db.Query(ctx, query, account, since)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var key string
		if err = rows.Scan(&key); err != nil {
			return nil, err
		}
		out = append(out, key)
	}
	return out, rows.Err()
}

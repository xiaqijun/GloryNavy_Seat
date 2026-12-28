package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// PaymentSummary is the authorized loan detail projection, never the contract
// payload, source account IDs or an unrelated account's contract history.
type PaymentSummary struct {
	ContractID    int64  `json:"contract_id,string"`
	Kind          string `json:"kind"`
	ExpectedMinor int64  `json:"expected_minor"`
}

func VerifiedPayments(ctx context.Context, db DBTX, caseID int64) ([]PaymentSummary, error) {
	rows, err := db.Query(ctx, `SELECT contract_id,kind,expected_minor FROM loan_payment_intents
		WHERE case_id=$1 AND state='verified' ORDER BY verified_at DESC, id DESC`, caseID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[PaymentSummary])
}

// Funding cannot close the handoff window while a borrower is still delivering
// collateral or an officer has yet to check the delivered items.
func PendingPledge(ctx context.Context, db DBTX, caseID int64) (bool, error) {
	var pending bool
	err := db.QueryRow(ctx, `SELECT EXISTS(
		SELECT 1 FROM loan_collateral_requests WHERE case_id=$1 AND state='awaiting_delivery'
	) OR EXISTS(
		SELECT 1 FROM loan_collateral WHERE case_id=$1 AND state='proposed'
	)`, caseID).Scan(&pending)
	return pending, err
}

// The reviewer and their decision remain on the case. The payment_verified
// audit entry identifies the operator who settled the balance.
func SettleCase(ctx context.Context, tx pgx.Tx, caseID, version int64) error {
	tag, err := tx.Exec(ctx, `UPDATE loan_cases SET state='settled',settled_at=now(),version=version+1,updated_at=now()
	  WHERE id=$1 AND version=$2 AND state IN ('active','defaulted')`, caseID, version)
	if err == nil && tag.RowsAffected() != 1 {
		return pgx.ErrNoRows
	}
	return err
}

func AdvancePartialPayment(ctx context.Context, tx pgx.Tx, caseID, version int64) error {
	tag, err := tx.Exec(ctx, `UPDATE loan_cases SET version=version+1,updated_at=now()
	  WHERE id=$1 AND version=$2 AND state IN ('active','defaulted')`, caseID, version)
	if err == nil && tag.RowsAffected() != 1 {
		return pgx.ErrNoRows
	}
	return err
}

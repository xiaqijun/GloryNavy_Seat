package store

import "context"

// HasDepositConflict runs under the shared pool lock. Corporate deposits
// from different operators have the same payer. Personal cash to an officer
// may also be a partial repayment, even if the principal is different.
func HasDepositConflict(ctx context.Context, db DBTX, c Contribution) (bool, error) {
	var conflict bool
	err := db.QueryRow(ctx, `
		SELECT EXISTS (
		    SELECT 1 FROM loan_contributions
		    WHERE id<>$1 AND state='pending' AND amount_minor=$2 AND lender_kind=$3
		      AND (($3='personal' AND source_character_id=$4)
		        OR ($3='corporation' AND corporation_id=$5))
		) OR ($3='personal' AND EXISTS (
		    SELECT 1 FROM loan_cases
		    WHERE borrower_character_id=$4
		      AND state IN ('approved','funding','active','defaulted','disputed')
		))`, c.ID, c.AmountMinor, c.LenderKind, c.SourceCharacterID, c.CorporationID).Scan(&conflict)
	return conflict, err
}

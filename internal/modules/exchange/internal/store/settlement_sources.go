package store

import "context"

type SettlementSourceRow struct {
	Order    ExchangeRedemption
	Delivery Delivery
}

// The caller verifies that every requested order was found under this account.
func SettlementSourceRows(ctx context.Context, db DBTX, account string, ids []int64) ([]SettlementSourceRow, error) {
	rows, err := db.Query(ctx, `SELECT r.id,r.account_id,r.recipient_id,r.settlement_reference,
  r.state,r.created_at,r.reward_content,d.status,d.evidence
FROM exchange_redemptions r JOIN exchange_deliveries d ON d.order_id=r.id
WHERE r.account_id=$1::uuid AND r.id=ANY($2::bigint[]) ORDER BY array_position($2::bigint[],r.id)`, account, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]SettlementSourceRow, 0, len(ids))
	for rows.Next() {
		var row SettlementSourceRow
		o := &row.Order
		if err := rows.Scan(&o.ID, &o.AccountID, &o.RecipientID, &o.SettlementReference,
			&o.State, &o.CreatedAt, &o.RewardContent, &row.Delivery.Status, &row.Delivery.Evidence); err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

// Lock this row after the redemption, in the same order as CheckDelivery.
func LockSettlementDelivery(ctx context.Context, db DBTX, id int64) (Delivery, error) {
	var d Delivery
	err := db.QueryRow(ctx, `SELECT status,evidence FROM exchange_deliveries WHERE order_id=$1 FOR UPDATE`, id).Scan(&d.Status, &d.Evidence)
	return d, err
}

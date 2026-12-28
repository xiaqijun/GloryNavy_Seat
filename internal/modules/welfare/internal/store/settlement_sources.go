package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// SettlementSources returns only the fields required by the duplicate check.
// A partial account-scoped result must not be interpreted as a clean scan.
func SettlementSources(ctx context.Context, db DB, account string, ids []int64) ([]Case, error) {
	rows, err := db.Query(ctx, `SELECT id,state,created_at,award_minor,settlement_reference,
		jsonb_build_object('payment_status',detail->'payment_status','character_id',detail->'character_id',
			'delivery',detail->'delivery','rewards',detail->'rewards')
		FROM welfare_cases WHERE account_id=$1 AND id=ANY($2::bigint[])`, account, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Case, 0, len(ids))
	for rows.Next() {
		var c Case
		c.AccountID = account
		if err := rows.Scan(&c.ID, &c.State, &c.CreatedAt, &c.Award, &c.Reference, &c.Detail); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(out) != len(ids) {
		return nil, pgx.ErrNoRows
	}
	return out, nil
}

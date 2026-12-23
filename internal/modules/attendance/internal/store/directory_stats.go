package store

import (
	"context"
	"github.com/jackc/pgx/v5/pgtype"
	"time"
)

// DirectoryPAP uses the same event window and original award account as PAPTotals.
// Group before returning to the client so a 50-row detail page never truncates totals.
func DirectoryPAP(ctx context.Context, db DBTX, users []pgtype.UUID, corps []int64, since, until time.Time) (map[string]int64, error) {
	rows, err := db.Query(ctx, `SELECT a.account_id::text, sum(a.points)::bigint
        FROM attendance_pap_awards a
        JOIN attendance_events e ON e.id = a.event_id
        WHERE a.account_id = ANY($1::uuid[]) AND e.corporation_id = ANY($2::bigint[])
          AND a.points > 0 AND e.starts_at >= $3 AND e.starts_at < $4
        GROUP BY a.account_id`, users, corps, since, until)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	amounts := make(map[string]int64)
	for rows.Next() {
		var account string
		var points int64
		if err := rows.Scan(&account, &points); err != nil {
			return nil, err
		}
		amounts[account] = points
	}
	return amounts, rows.Err()
}

package store

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ListIssuedKeyAccounts includes historical keys, but excludes provisioning
// attempts that never recorded a remote key.
func ListIssuedKeyAccounts(ctx context.Context, db *pgxpool.Pool, after string, limit int) ([]string, error) {
	rows, err := db.Query(ctx, `SELECT DISTINCT account_id FROM sentry_keys
		WHERE remote_key_id <> '' AND (NULLIF($1, '')::uuid IS NULL OR account_id > NULLIF($1, '')::uuid)
		ORDER BY account_id LIMIT $2`, after, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

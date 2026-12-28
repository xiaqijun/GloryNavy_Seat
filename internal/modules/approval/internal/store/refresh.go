package store

import (
	"context"
	"errors"
	"slices"

	"glorynavy.local/seat/internal/platform/reviewqueue"
)

var ErrRefreshSuperseded = errors.New("approval refresh superseded")

type refreshKey struct {
	source string
	id     int64 // zero is reserved for the source's reconciliation marker
}

type rowStamp struct {
	xmin    string
	version int64
}

// PostgreSQL xmin identifies the writer of the visible row. Compare equality
// over one short-lived refresh only. Never persist or order transaction IDs.
// Delivery evidence can change even while the business version stays equal.
type RefreshStamp map[refreshKey]rowStamp

// Capture one database snapshot before calling any source. Release the
// connection immediately so even a one-connection pool can read the source.
func (s Index) RefreshStamp(ctx context.Context, ids []int64) (RefreshStamp, error) {
	if s.Pool == nil {
		return nil, nil
	}
	return readStamp(ctx, s.Pool, ids)
}

func readStamp(ctx context.Context, db DBTX, ids []int64) (RefreshStamp, error) {
	rows, err := db.Query(ctx, `SELECT source,0::bigint,xmin::text,0::bigint FROM approval_projection_runs
		UNION ALL
		SELECT source,source_id,xmin::text,source_version FROM approval_items WHERE source_id=ANY($1::bigint[])`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	stamp := make(RefreshStamp)
	for rows.Next() {
		var k refreshKey
		var v rowStamp
		if err := rows.Scan(&k.source, &k.id, &v.xmin, &v.version); err != nil {
			return nil, err
		}
		stamp[k] = v
	}
	return stamp, rows.Err()
}

func (s Index) PublishItems(ctx context.Context, before RefreshStamp, items []reviewqueue.Item) error {
	if s.Pool == nil {
		return ErrUnavailable
	}
	sources := make([]string, len(items))
	ids := make([]int64, len(items))
	for i, item := range items {
		sources[i], ids[i] = item.Source, item.ID
	}
	slices.Sort(sources)
	sources = slices.Compact(sources)
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// Every publisher takes this same lock. Acquire it in deterministic
	// order across mixed welfare and exchange batches, including first use.
	for _, source := range sources {
		prior, exists := before[refreshKey{source, 0}]
		if !exists {
			tag, err := tx.Exec(ctx, `INSERT INTO approval_projection_runs(source,state) VALUES($1,'stale')
				ON CONFLICT(source) DO NOTHING`, source)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				return ErrRefreshSuperseded
			}
			continue
		}
		var current string
		if err := tx.QueryRow(ctx, `SELECT xmin::text FROM approval_projection_runs WHERE source=$1 FOR UPDATE`, source).Scan(&current); err != nil {
			return err
		}
		if current != prior.xmin {
			return ErrRefreshSuperseded
		}
	}
	after, err := readStamp(ctx, tx, ids)
	if err != nil {
		return err
	}
	for _, item := range items {
		k := refreshKey{item.Source, item.ID}
		if before[k] != after[k] || after[k].version > item.Version {
			return ErrRefreshSuperseded
		}
	}
	// A running scan cannot safely infer that missing IDs were deleted.
	// Keep errors and stale markers until the next complete reconciliation.
	if _, err := tx.Exec(ctx, `UPDATE approval_projection_runs SET state='stale'
		WHERE source=ANY($1::text[]) AND state='running'`, sources); err != nil {
		return err
	}
	for _, item := range items {
		if err := upsert(ctx, tx, item); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

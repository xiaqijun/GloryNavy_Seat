package approval

import (
	"context"
	"errors"
	"testing"
	"time"

	"glorynavy.local/seat/internal/platform/reviewqueue"
	"glorynavy.local/seat/internal/testutil"
)

func TestInterruptedProjectionKeepsSnapshotAndSignalsFailure(t *testing.T) {
	pool := testutil.Database(t)
	p := NewProjection(pool)
	ctx := t.Context()
	item := reviewqueue.Item{ID: 1, Source: "exchange", Kind: "exchange", State: "pending", Account: "11111111-1111-4111-8111-111111111111", Version: 1, Time: time.Now()}
	source := reviewqueue.Source{ID: item.Source, Snapshot: func(context.Context) ([]reviewqueue.Item, error) {
		return []reviewqueue.Item{item}, nil
	}}
	refresh := func() {
		t.Helper()
		if err := p.Reconcile(ctx, []reviewqueue.Source{source}); err != nil {
			t.Fatal(err)
		}
	}
	check := func(want string, version int, outdated bool) {
		t.Helper()
		var state string
		var got int
		err := pool.QueryRow(ctx, `SELECT r.state, i.source_version FROM approval_projection_runs r
			JOIN approval_items i ON i.source=r.source WHERE r.source=$1 AND i.source_id=$2`, item.Source, item.ID).Scan(&state, &got)
		if err != nil || state != want || got != version {
			t.Errorf("projection %q version %d, want %q version %d: %v", state, got, want, version, err)
		}
		stale, err := p.Index.StaleSources(ctx, 5*time.Minute)
		if err != nil || (len(stale) > 0) != outdated {
			t.Errorf("stale sources: %v (%v), want stale=%t", stale, err, outdated)
		}
	}
	refresh()
	check("fresh", 1, false)
	for _, failScan := range []bool{true, false} {
		request, cancel := context.WithCancel(ctx)
		interrupted := source
		interrupted.Snapshot = func(context.Context) ([]reviewqueue.Item, error) {
			cancel()
			if failScan {
				return nil, request.Err()
			}
			return []reviewqueue.Item{}, nil
		}
		err := p.Reconcile(request, []reviewqueue.Source{interrupted})
		cancel()
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("cancelled refresh: %v", err)
		}
		check("error", int(item.Version), true)
		item.Version++
		refresh()
		check("fresh", int(item.Version), false)
	}
}

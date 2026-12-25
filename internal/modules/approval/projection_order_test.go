package approval

import (
	"context"
	"errors"
	"testing"
	"time"

	"glorynavy.local/seat/internal/platform/reviewqueue"
	"glorynavy.local/seat/internal/testutil"
)

// Model independent servers taking snapshots in order, then finishing in reverse.
func TestConcurrentProjectionPublish(t *testing.T) {
	pool := testutil.Database(t)
	first, second := NewProjection(pool), NewProjection(pool)
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	item := func(id, version int64) reviewqueue.Item {
		return reviewqueue.Item{Source: "exchange", Kind: "exchange", ID: id, Version: version, State: "pending", Account: "11111111-1111-4111-8111-111111111111", Time: time.Now()}
	}
	run := func(p *Projection, snapshot func(context.Context) ([]reviewqueue.Item, error)) error {
		return p.Reconcile(ctx, []reviewqueue.Source{{ID: "exchange", Snapshot: snapshot}})
	}
	snapshot := func(rows ...reviewqueue.Item) func(context.Context) ([]reviewqueue.Item, error) {
		return func(context.Context) ([]reviewqueue.Item, error) { return rows, nil }
	}
	verify := func(t *testing.T, n int, version int64) {
		t.Helper()
		var count int
		var v int64
		if e := pool.QueryRow(ctx, "SELECT count(*), coalesce(max(source_version) filter(where source_id=1),0) FROM approval_items WHERE source='exchange'").Scan(&count, &v); e != nil {
			t.Fatal(e)
		}
		if count != n || v != version {
			t.Errorf("got %d items, first version %d, want %d items, first version %d", count, v, n, version)
		}
	}
	// A late snapshot must not resurrect id=2, drop id=3, or undo version 2.
	if e := run(first, snapshot(item(1, 1), item(2, 1))); e != nil {
		t.Fatal(e)
	}
	e := run(first, func(context.Context) ([]reviewqueue.Item, error) {
		if err := run(second, snapshot(item(1, 2), item(3, 1))); err != nil {
			t.Fatal(err)
		}
		return []reviewqueue.Item{item(1, 1), item(2, 1)}, nil
	})
	if e == nil {
		t.Error("obsolete publish reported success")
	}
	verify(t, 2, 2)
	var present bool
	if err := pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM approval_items WHERE source='exchange' AND source_id=3)").Scan(&present); err != nil || !present {
		t.Errorf("new item missing: %v", err)
	}
	// Late failures must not change the newer run's health.
	e = run(first, func(context.Context) ([]reviewqueue.Item, error) {
		if err := run(second, snapshot(item(1, 3))); err != nil {
			t.Fatal(err)
		}
		return nil, errors.New("obsolete error")
	})
	if e == nil {
		t.Error("snapshot error swallowed")
	}
	var state string
	if err := pool.QueryRow(ctx, "SELECT state FROM approval_projection_runs WHERE source='exchange'").Scan(&state); err != nil || state != "fresh" {
		t.Errorf("run state %s: %v", state, err)
	}
	verify(t, 1, 3)
	// Normal updates, including a full snapshot with a lower row version.
	if err := first.Index.ReplaceSource(ctx, "exchange", []reviewqueue.Item{item(1, 2)}); err != nil {
		t.Fatal(err)
	}
	verify(t, 1, 3)
	// New orders refreshed during a full scan must not be deleted by the scan.
	_ = run(first, func(context.Context) ([]reviewqueue.Item, error) {
		if err := second.RefreshItem(ctx, 4, func(context.Context, int64) (reviewqueue.Item, error) { return item(4, 1), nil }); err != nil {
			t.Fatal(err)
		}
		return []reviewqueue.Item{item(1, 3)}, nil
	})
	verify(t, 2, 3)
	stale, err := first.Index.StaleSources(ctx, time.Hour)
	if err != nil || len(stale) != 1 || stale[0] != "exchange" {
		t.Errorf("interrupted scan was not marked stale: %v %v", stale, err)
	}
	if err := run(second, snapshot()); err != nil {
		t.Fatal(err)
	}
	verify(t, 0, 0)
}

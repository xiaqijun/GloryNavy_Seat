package app

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"glorynavy.local/seat/internal/platform/reviewqueue"
	"glorynavy.local/seat/internal/testutil"
)

func TestApprovalRecoversAfterInitialSnapshotFailure(t *testing.T) {
	pool := testutil.Database(t)
	h, p, err := approvalHandler(pool, false, nil, []string{"approval"}, nil, nil, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	var allow atomic.Bool
	var reads atomic.Int64
	source := reviewqueue.Source{
		ID: "loan",
		Access: func(context.Context, string) (reviewqueue.Access, error) {
			return reviewqueue.Access{Allowed: true}, nil
		},
		Query: func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
			reads.Add(1)
			return reviewqueue.Page{}, nil
		},
		Snapshot: func(context.Context) ([]reviewqueue.Item, error) {
			if !allow.Load() {
				return nil, errors.New("temporary failure")
			}
			return []reviewqueue.Item{{Source: "loan", Kind: "loan", ID: 1, Version: 1, State: "submitted", Account: "11111111-1111-4111-8111-111111111111", Time: time.Now()}}, nil
		},
	}
	h.Service.Sources = []reviewqueue.Source{source}
	ctx, cancel := context.WithTimeout(t.Context(), 12*time.Second)
	p.Interval = 100 * time.Millisecond
	done := make(chan struct{})
	go func() { defer close(done); p.Run(ctx, h.Service.Sources) }()
	defer func() { cancel(); <-done }()
	filter := reviewqueue.Filter{View: "pending"}
	const reviewer = "22222222-2222-4222-8222-222222222222"
	for {
		var state string
		if err = pool.QueryRow(ctx, "SELECT coalesce((SELECT state FROM approval_projection_runs WHERE source='loan'),'')").Scan(&state); err != nil {
			t.Fatal(err)
		}
		if state == "error" {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if _, err := h.Service.List(ctx, reviewer, filter, ""); err != nil || reads.Load() == 0 {
		t.Fatalf("source fallback not used: %v", err)
	}
	allow.Store(true)
	for ctx.Err() == nil {
		page, err := h.Service.List(ctx, reviewer, filter, "")
		if err != nil {
			t.Fatal(err)
		}
		if len(page.Items) == 1 && page.Items[0].ID == 1 {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("a successful background refresh never restored the index")
}

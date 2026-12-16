package approval

import (
	"context"
	"errors"
	"testing"
	"time"

	"glorynavy.local/seat/internal/platform/reviewqueue"
)

func TestProjectionRefreshWhileReconciling(t *testing.T) {
	p := NewProjection(nil)
	p.mu.Lock()
	defer p.mu.Unlock()
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Millisecond)
	defer cancel()
	err := p.RefreshItem(ctx, 17, func(context.Context, int64) (reviewqueue.Item, error) {
		t.Fatal("must not read a new snapshot while the previous one is being replaced")
		return reviewqueue.Item{}, nil
	})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("expected bounded wait, got %v", err)
	}
}

func TestProjectionRefreshReleasesLockAfterSourceFailure(t *testing.T) {
	p := NewProjection(nil)
	sourceErr := errors.New("order source temporarily unavailable")
	err := p.RefreshItem(t.Context(), 17, func(_ context.Context, id int64) (reviewqueue.Item, error) {
		if id != 17 {
			t.Fatalf("refreshed order %d", id)
		}
		return reviewqueue.Item{}, sourceErr
	})
	if !errors.Is(err, sourceErr) {
		t.Fatalf("expected source failure, got %v", err)
	}
	if !p.mu.TryLock() {
		t.Fatal("regular reconciliation blocked after source failure")
	}
	p.mu.Unlock()
}

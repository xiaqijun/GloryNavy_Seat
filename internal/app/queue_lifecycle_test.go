package app

import (
	"context"
	"io"
	"log/slog"
	"testing"
	"time"

	"glorynavy.local/seat/internal/testutil"
)

// No EVE credentials or SDE scheduler. The loan worker uses local snapshots.
func TestBusinessJobsWithoutEVESchedulers(t *testing.T) {
	pool := testutil.Database(t)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	a, err := New(pool, logger, "test", []string{"system", "identity", "eve", "access", "loan"}, AuthConfig{})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	done := make(chan struct{})
	go func() { defer close(done); a.Run(ctx) }()
	defer func() {
		cancel()
		select {
		case <-done:
		case <-time.After(10 * time.Second):
			t.Error("queue did not stop")
		}
	}()
	var projections int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM approval_projection_runs").Scan(&projections); err != nil {
		t.Fatal(err)
	}
	if projections != 0 {
		t.Errorf("disabled approval built %d projections", projections)
	}
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		var complete bool
		if err := pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM river_job WHERE kind='loan.credit-dispatch.v1' AND state='completed')").Scan(&complete); err != nil {
			t.Fatal(err)
		}
		if complete {
			return
		}
		select {
		case <-ticker.C:
		case <-done:
			t.Fatal("job runtime exited before processing the loan queue")
		case <-ctx.Done():
			t.Fatal("loan dispatch did not complete without SSO and SDE")
		}
	}
}

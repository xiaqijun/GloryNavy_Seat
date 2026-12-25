package approval

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/approval/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

func TestDetailRespectsIndexCohortAndCurrentAccess(t *testing.T) {
	ctx := context.Background()
	s := NewService(nil, nil)
	s.UseIndex, s.IndexAccounts = true, []string{"included"}
	s.AccessCacheTTL = time.Minute
	s.index = dualReadIndex{page: store.Result{Items: []reviewqueue.Item{{ID: 7, Version: 1}}}}
	allowed := true
	s.Sources = []reviewqueue.Source{{
		ID: "loan",
		Access: func(context.Context, string) (reviewqueue.Access, error) {
			return reviewqueue.Access{Allowed: allowed}, nil
		},
		QueryAuthorized: func(_ context.Context, _ string, f reviewqueue.Filter, _ reviewqueue.Position, _ int, a reviewqueue.Access) (reviewqueue.Page, error) {
			if f.ID != 7 || !a.Allowed {
				t.Fatalf("detail scope: id=%d allowed=%v", f.ID, a.Allowed)
			}
			return reviewqueue.Page{Items: []reviewqueue.Item{{ID: 7, Version: 2}}}, nil
		},
	}}
	if got, err := s.Detail(ctx, "outside", "loan", "7"); err != nil || got.Version != 2 {
		t.Errorf("non-index account detail version=%d err=%v", got.Version, err)
	}
	if _, err := s.sourceAccess(ctx, "included", s.Sources[0], true); err != nil {
		t.Fatal(err)
	}
	if got, err := s.Detail(ctx, "included", "loan", "7"); err != nil || got.Version != 1 {
		t.Fatalf("index account detail version=%d err=%v", got.Version, err)
	}
	allowed = false
	if _, err := s.Detail(ctx, "included", "loan", "7"); !errors.Is(err, pgx.ErrNoRows) {
		t.Errorf("detail used cached list access after revocation: %v", err)
	}
}

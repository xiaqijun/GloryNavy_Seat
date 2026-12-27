package app

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/welfare"
	"glorynavy.local/seat/internal/platform/reviewqueue"
	"glorynavy.local/seat/internal/testutil"
)

// Use the registered welfare adapter to ensure the specialist restriction
// survives the trip through the shared list and detail SQL.
func TestApprovalSpecialistScopeAndDetail(t *testing.T) {
	ctx := t.Context()
	pool := testutil.Database(t)
	const actor = "11111111-1111-4111-8111-111111111111"
	const member = "22222222-2222-4222-8222-222222222222"
	const absent = "33333333-3333-4333-8333-333333333333"
	full := false
	w := &welfare.Service{Pool: pool,
		Corporations: func(context.Context, string) ([]welfare.Corporation, error) {
			return []welfare.Corporation{{ID: 7, Compensate: true, Manage: full}, {ID: 8, Manage: true}}, nil
		},
		Members: func(context.Context, string, int64) ([]welfare.Character, error) {
			return []welfare.Character{{AccountID: member}, {AccountID: actor}}, nil
		}}
	h, _, err := approvalHandler(pool, false, nil, []string{"approval", "welfare"}, nil, w, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	s := h.Service
	s.IndexReady = func() bool { return true }
	records := []reviewqueue.Item{
		{ID: 1, Kind: "srp", Corporation: "7", Account: member},
		{ID: 2, Kind: "solo", Corporation: "7", Account: member},
		{ID: 3, Kind: "activity_5", Corporation: "7", Account: member},
		{ID: 4, Kind: "activity_5", Corporation: "8", Account: member},
		{ID: 5, Kind: "srp", Corporation: "7", Account: absent},
		{ID: 6, Kind: "solo", Corporation: "7", Account: actor},
		{ID: 7, Kind: "titan", Corporation: "7", Account: member, History: true},
	}
	for i := range records {
		r := &records[i]
		r.Source, r.Version, r.State = "welfare", 1, "submitted"
		r.Time = time.Unix(r.ID, 0)
		r.Payload = []byte(`{"detail":{},"state":"submitted"}`)
	}
	if err = s.Index.ReplaceSource(ctx, "welfare", records); err != nil {
		t.Fatal(err)
	}
	check := func(view, corp string, want int) {
		t.Helper()
		page, e := s.List(ctx, actor, reviewqueue.Filter{View: view, Corporation: corp}, "")
		if e != nil || len(page.Unavailable) > 0 || len(page.Items) != want || page.Counts[view] != int64(want) {
			t.Errorf("%s corp=%s: %d rows, counts=%v, unavailable=%v, err=%v, want %d", view, corp, len(page.Items), page.Counts, page.Unavailable, e, want)
		}
	}
	check("pending", "", 3)
	check("pending", "7", 2)
	check("history", "7", 0)
	// Force the index-only detail branch also used by loans. Check SQL binding
	// and both positive and negative object access with the very same scope.
	s.Sources[0].Detail = nil
	if item, e := s.Detail(ctx, actor, "welfare", "1"); e != nil || item.ID != 1 {
		t.Errorf("permitted detail: %d %v", item.ID, e)
	}
	for _, id := range []string{"3", "5", "7"} {
		if _, e := s.Detail(ctx, actor, "welfare", id); !errors.Is(e, pgx.ErrNoRows) {
			t.Errorf("unexpected detail %s err=%v", id, e)
		}
	}
	full = true
	s.InvalidateAccess()
	check("pending", "7", 4)
	check("history", "7", 1)
	full = false
	s.InvalidateAccess()
	check("pending", "7", 2)
}

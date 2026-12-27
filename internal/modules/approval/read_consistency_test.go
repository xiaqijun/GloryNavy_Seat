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

type observedReadIndex struct {
	dualReadIndex
	healthErr      error
	healthReads    int
	diffContextErr error
}

func (i *observedReadIndex) StaleSources(context.Context, time.Duration) ([]string, error) {
	i.healthReads++
	return i.stale, i.healthErr
}

func (i *observedReadIndex) RecordDualReadDiff(ctx context.Context, _ string, _ string, reason, _ string, _ int64, _ int64, _ int64) error {
	i.diffContextErr = ctx.Err()
	if _, bounded := ctx.Deadline(); !bounded {
		i.diffContextErr = errors.New("missing diagnostic timeout")
	}
	i.diffCh <- reason
	return nil
}

func allowReadManager(context.Context, string) (reviewqueue.Access, error) {
	return reviewqueue.Access{Allowed: true}, nil
}

func TestDualReadSnapshotBeforeResponseActionRestriction(t *testing.T) {
	// Reproduce the HTTP path pruning a merged cancellation after List has
	// started the background query. A genuine difference on row 2 must win.
	release := make(chan struct{})
	items := func() []reviewqueue.Item {
		return []reviewqueue.Item{
			{ID: 1, Source: "welfare", State: "cancel_requested", Actions: []string{"approve_cancel", "reject_cancel"}},
			{ID: 2, Source: "welfare", State: "submitted"},
		}
	}
	diffs := make(chan string, 1)
	s := &Service{UseIndex: true, DualRead: true, index: dualReadIndex{
		page: store.Result{Items: items(), Counts: map[string]int64{"pending": 2}}, diffCh: diffs,
	}, Sources: []reviewqueue.Source{{
		ID: "welfare", Access: allowReadManager,
		Query: func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
			<-release
			rows := items()
			rows[1].State = "approved"
			return reviewqueue.Page{Items: rows, Counts: map[string]int64{"pending": 2}}, nil
		},
	}}}
	result, err := s.List(t.Context(), "manager", reviewqueue.Filter{View: "pending"}, "")
	if err != nil || len(result.Items) != 2 {
		close(release)
		t.Fatal(err)
	}
	result.Items[0].Actions = []string{"reject_cancel"}
	close(release)
	select {
	case diff := <-diffs:
		if diff != "item_1_state" {
			t.Fatalf("response mutation obscured the real difference: %s", diff)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("missing dual-read diagnostic")
	}
}

func TestDualReadDiagnosticsOutliveExpiredComparison(t *testing.T) {
	index := &observedReadIndex{dualReadIndex: dualReadIndex{diffCh: make(chan string, 1)}}
	s := &Service{index: index}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	s.persistDualReadDiff(ctx, "manager", reviewqueue.Filter{View: "pending"}, "legacy_error", Result{}, Result{})
	if index.diffContextErr != nil || len(index.diffCh) != 1 {
		t.Fatal("diagnostic did not have its own bounded lifetime", index.diffContextErr)
	}
}

func TestIndexedReadHealthAndDecorationFailures(t *testing.T) {
	index := &observedReadIndex{healthErr: errors.New("missing health data")}
	index.page = store.Result{Items: []reviewqueue.Item{{Source: "loan", ID: 1}, {Source: "loan", ID: 2}, {Source: "exchange", ID: 1}}, HasNext: true}
	s := &Service{UseIndex: true, index: index, Sources: []reviewqueue.Source{
		{ID: "loan", Access: allowReadManager},
		{ID: "exchange", Access: allowReadManager},
	}}
	read := func() Result {
		t.Helper()
		r, err := s.List(t.Context(), "manager", reviewqueue.Filter{View: "pending"}, "")
		if err != nil || len(r.Items) != 3 {
			t.Fatal(r, err)
		}
		return r
	}
	r := read()
	for _, it := range r.Items {
		if !it.Stale || it.SourceStatus != "stale" || r.SourceStatus[it.Source] != it.SourceStatus {
			t.Errorf("healthy despite status read failure: %+v", it)
		}
	}
	index.healthErr = nil
	s.Sources[0].Decorate = func(_ context.Context, _ string, item *reviewqueue.Item) error {
		item.Actions = []string{"approve"}
		if item.ID == 2 {
			return errors.New("invalid projection")
		}
		return nil
	}
	r = read()
	if len(r.Unavailable) != 1 || r.Unavailable[0] != "loan" || r.Next != "" || r.SourceStatus["loan"] != "unavailable" || r.Items[2].SourceStatus != "available" || index.healthReads != 2 {
		t.Fatalf("inconsistent partial result: %+v", r)
	}
	for _, it := range r.Items[:2] {
		if it.SourceStatus != "unavailable" || it.Actions == nil || len(it.Actions) != 0 {
			t.Errorf("failed source kept actions or status: %+v", it)
		}
	}
}

func TestDetailHealthFallbackAndCohortMetadata(t *testing.T) {
	index := &observedReadIndex{}
	index.page.Items = []reviewqueue.Item{{Source: "loan", ID: 7, Version: 1, Actions: []string{"approve"}}}
	calls := 0
	current := reviewqueue.Item{ID: 7, Version: 2}
	s := &Service{UseIndex: true, IndexAccounts: []string{"pilot"}, index: index, Sources: []reviewqueue.Source{{
		ID: "loan", Access: allowReadManager, Capabilities: reviewqueue.Capabilities{DetailKind: "loan-review"},
		QueryAuthorized: func(_ context.Context, _ string, f reviewqueue.Filter, _ reviewqueue.Position, limit int, a reviewqueue.Access) (reviewqueue.Page, error) {
			calls++
			if f.ID != 7 || limit != 1 || !a.Allowed {
				t.Fatal(f, limit, a)
			}
			return reviewqueue.Page{Items: []reviewqueue.Item{current}}, nil
		},
	}}}
	read := func(user string, want int64) {
		t.Helper()
		r, err := s.Detail(t.Context(), user, "loan", "7")
		if err != nil || r.Version != want || r.ID != 7 || r.Source != "loan" || r.DetailKind != "loan-review" || r.SummaryVersion != want || r.Actions == nil || r.Stale || r.SourceStatus != "available" {
			t.Errorf("user %s: item=%+v, err=%v", user, r, err)
		}
	}
	read("outside", 2)
	if index.healthReads != 0 {
		t.Fatal("outside account hit index")
	}
	read("pilot", 1)
	if calls != 1 {
		t.Fatal("healthy indexed read called source query")
	}
	index.stale = []string{"loan"}
	read("pilot", 2)
	index.stale = nil
	index.healthErr = errors.New("health unknown")
	read("pilot", 2)
	if calls != 3 {
		t.Errorf("got %d source queries, expected 3", calls)
	}
	for _, wrong := range []reviewqueue.Item{{ID: 7, Source: "welfare"}, {ID: 8, Source: "loan"}} {
		current = wrong
		for _, user := range []string{"outside", "pilot"} {
			if _, err := s.Detail(t.Context(), user, "loan", "7"); err == nil {
				t.Errorf("accepted unrelated row %+v for %s", wrong, user)
			}
		}
	}
	s.Sources[0].IndexOnly = true
	s.Sources[0].QueryAuthorized = nil
	if it, err := s.Detail(t.Context(), "pilot", "loan", "7"); err != nil || it.SourceStatus != "stale" || !it.Stale || len(it.Actions) != 0 || it.Actions == nil {
		t.Errorf("stale index-only detail: %+v %v", it, err)
	}
	index.page.Items = nil
	s.Sources[0].Query = func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
		t.Fatal("bypassed failed index authorization")
		return reviewqueue.Page{}, nil
	}
	if _, err := s.Detail(t.Context(), "pilot", "loan", "7"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatal(err)
	}
}

func TestDetailRejectsMismatchedAdapterAndStaleRevocation(t *testing.T) {
	index := &observedReadIndex{}
	index.page.Items = []reviewqueue.Item{{ID: 7, Source: "loan"}}
	index.stale = []string{"loan"}
	s := &Service{UseIndex: true, index: index, Sources: []reviewqueue.Source{{
		ID: "loan", Access: allowReadManager, IndexAccess: allowReadManager,
		QueryAuthorized: func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int, reviewqueue.Access) (reviewqueue.Page, error) {
			t.Fatal("stale fallback bypassed current access")
			return reviewqueue.Page{}, nil
		},
	}}}
	for _, wrong := range []reviewqueue.Item{{Source: "exchange", ID: 7}, {Source: "loan", ID: 8}} {
		s.Sources[0].Detail = func(context.Context, string, int64) (reviewqueue.Item, error) {
			return wrong, nil
		}
		if _, err := s.Detail(t.Context(), "pilot", "loan", "7"); !errors.Is(err, pgx.ErrNoRows) {
			t.Errorf("unrelated source row %+v: %v", wrong, err)
		}
	}
	if index.healthReads != 0 {
		t.Fatal("source-owned detail performed an index health check")
	}
	s.Sources[0].Detail = nil
	s.Sources[0].Access = func(context.Context, string) (reviewqueue.Access, error) {
		return reviewqueue.Access{}, nil
	}
	if _, err := s.Detail(t.Context(), "pilot", "loan", "7"); !errors.Is(err, pgx.ErrNoRows) {
		t.Errorf("stale fallback ignored revoked access: %v", err)
	}
}

func TestIndexedReadMissingIndexUsesUnreadyPath(t *testing.T) {
	s := NewService(nil, nil)
	s.UseIndex = true
	s.Sources = []reviewqueue.Source{{
		ID: "loan", Access: allowReadManager,
		Query: func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
			return reviewqueue.Page{Items: []reviewqueue.Item{{Source: "loan", ID: 7}}}, nil
		},
	}}
	if s.useIndexFor("pilot") {
		t.Fatal("missing index incorrectly treated as ready")
	}
	r, err := s.List(t.Context(), "pilot", reviewqueue.Filter{View: "pending"}, "")
	if err != nil || len(r.Items) != 1 || r.Items[0].ID != 7 {
		t.Fatalf("legacy list unavailable: %+v %v", r, err)
	}
	if it, err := s.Detail(t.Context(), "pilot", "loan", "7"); err != nil || it.ID != 7 {
		t.Fatalf("legacy detail unavailable: %+v %v", it, err)
	}
}

func TestIndexedStaleSummaryKeepsAuditWithoutActionsOrDualRead(t *testing.T) {
	for _, tc := range []struct {
		name    string
		empty   bool
		unknown bool
	}{
		{name: "stale source"},
		{name: "unknown health", unknown: true},
		{name: "stale empty page", empty: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			index := &observedReadIndex{dualReadIndex: dualReadIndex{
				stale: []string{"loan"}, diffCh: make(chan string, 1),
			}}
			if tc.unknown {
				index.stale = nil
				index.healthErr = errors.New("unknown")
			}
			if !tc.empty {
				index.page.Items = []reviewqueue.Item{
					{ID: 1, Source: "loan", Action: "review"},
					{ID: 2, Source: "exchange", Action: "review"},
				}
			}
			calls := make(chan struct{}, 2)
			s := &Service{UseIndex: true, DualRead: true, index: index, dualReadSem: make(chan struct{}, 1)}
			for _, source := range []string{"loan", "exchange"} {
				s.Sources = append(s.Sources, reviewqueue.Source{
					ID: source, Access: allowReadManager,
					Decorate: func(_ context.Context, _ string, item *reviewqueue.Item) error {
						item.Actions = []string{"revert_review"}
						return nil
					},
					Query: func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
						calls <- struct{}{}
						return reviewqueue.Page{}, nil
					},
				})
			}
			r, err := s.List(t.Context(), "manager", reviewqueue.Filter{View: "history"}, "")
			if err != nil || len(r.Items) != len(index.page.Items) || r.SourceStatus["loan"] != "stale" {
				t.Fatal(r, err)
			}
			for _, row := range r.Items {
				stale := tc.unknown || row.Source == "loan"
				if row.Stale != stale || row.Action != "review" || row.Actions == nil || (len(row.Actions) == 0) != stale {
					t.Errorf("incorrect action metadata: %+v", row)
				}
			}
			// Claim the only slot. Any accidental comparison must finish
			// before we can inspect calls, without a sleep-based assertion.
			select {
			case s.dualReadSem <- struct{}{}:
				<-s.dualReadSem
			case <-time.After(3 * time.Second):
				t.Fatal("dual read still running")
			}
			if len(calls) != 0 || len(index.diffCh) != 0 {
				t.Fatal("stale comparison was not skipped")
			}
		})
	}
}

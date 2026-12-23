package approval

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/approval/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
	"strings"
	"testing"
	"time"
)

func TestNormalizeItemKeepsDetailJSONShape(t *testing.T) {
	item := reviewqueue.Item{}
	normalizeItem(&item)
	b, err := json.Marshal(item)
	if err != nil {
		t.Fatal(err)
	}
	var raw map[string]any
	if err := json.Unmarshal(b, &raw); err != nil {
		t.Fatal(err)
	}
	if actions, ok := raw["actions"].([]any); !ok || actions == nil {
		t.Fatalf("actions JSON = %#v, want empty array", raw["actions"])
	}
	if payload, ok := raw["payload"].(map[string]any); !ok || payload == nil {
		t.Fatalf("payload JSON = %#v, want object", raw["payload"])
	}
}

func TestIndexAllowlistControlsReadPath(t *testing.T) {
	s := &Service{UseIndex: true, Index: &store.Index{}, IndexAccounts: []string{"pilot"}}
	if !s.useIndexFor("pilot") {
		t.Fatal("allowlisted account did not use index")
	}
	if s.useIndexFor("other") {
		t.Fatal("non-allowlisted account used index")
	}
	s.IndexAccounts = nil
	if !s.useIndexFor("other") {
		t.Fatal("empty allowlist did not preserve all-account index mode")
	}
}

type dualReadIndex struct {
	page   store.Result
	diffCh chan string
	stale  []string
}

func (f dualReadIndex) List(context.Context, []store.Scope, string, reviewqueue.Filter, reviewqueue.Position, int) (store.Result, error) {
	return f.page, nil
}

func (f dualReadIndex) Get(context.Context, []store.Scope, string, string, int64) (reviewqueue.Item, error) {
	if len(f.page.Items) == 0 {
		return reviewqueue.Item{}, pgx.ErrNoRows
	}
	return f.page.Items[0], nil
}

func (f dualReadIndex) StaleSources(context.Context, time.Duration) ([]string, error) {
	return f.stale, nil
}

func (f dualReadIndex) RecordDualReadDiff(_ context.Context, _ string, _ string, reason, _ string, _ int64, _ int64, _ int64) error {
	f.diffCh <- reason
	return nil
}

func TestDualReadRunsLegacyProjectionAndPersistsDrift(t *testing.T) {
	diffs := make(chan string, 1)
	indexedItem := reviewqueue.Item{Source: "welfare", ID: 1, Version: 2, Account: "a", State: "submitted", Status: "submitted", Time: time.Unix(10, 0).UTC()}
	s := &Service{
		UseIndex: true,
		DualRead: true,
		index:    dualReadIndex{page: store.Result{Items: []reviewqueue.Item{indexedItem}, Counts: map[string]int64{"pending": 1}}, diffCh: diffs},
		Sources: []reviewqueue.Source{{
			ID: "welfare",
			Access: func(context.Context, string) (reviewqueue.Access, error) {
				return reviewqueue.Access{Allowed: true}, nil
			},
			Query: func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
				legacy := indexedItem
				legacy.Status = "approved"
				return reviewqueue.Page{Items: []reviewqueue.Item{legacy}, Counts: map[string]int64{"pending": 1}}, nil
			},
		}},
	}
	got, err := s.List(context.Background(), "manager", reviewqueue.Filter{View: "pending"}, "")
	if err != nil || len(got.Items) != 1 {
		t.Fatalf("indexed list = %+v, err=%v", got, err)
	}
	select {
	case reason := <-diffs:
		if reason != "item_0_status" {
			t.Fatalf("dual-read reason = %q", reason)
		}
	case <-time.After(time.Second):
		t.Fatal("dual-read diff was not persisted")
	}
}

func TestIndexedListDoesNotFanOutToLegacySourceQueries(t *testing.T) {
	indexedItem := reviewqueue.Item{
		Source:  "future",
		ID:      7,
		Version: 3,
		Account: "account-1",
		State:   "submitted",
		Status:  "submitted",
		Time:    time.Unix(20, 0).UTC(),
	}
	s := &Service{
		UseIndex: true,
		index: dualReadIndex{page: store.Result{
			Items:  []reviewqueue.Item{indexedItem},
			Counts: map[string]int64{"pending": 1},
		}},
		Sources: []reviewqueue.Source{{
			ID:        "future",
			IndexOnly: true,
			Access: func(context.Context, string) (reviewqueue.Access, error) {
				return reviewqueue.Access{Allowed: true}, nil
			},
			Query: func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
				t.Fatal("indexed list called a legacy source query")
				return reviewqueue.Page{}, nil
			},
		}},
	}
	result, err := s.List(context.Background(), "manager", reviewqueue.Filter{View: "pending"}, "")
	if err != nil || len(result.Items) != 1 || result.Items[0].SourceStatus != "available" {
		t.Fatalf("indexed list = %+v, err=%v", result, err)
	}
}

func TestSourceAccessCacheReusesSharedScopeAcrossListPaths(t *testing.T) {
	calls := 0
	s := &Service{AccessCacheTTL: time.Minute, accessCache: map[string]accessCacheEntry{}}
	source := reviewqueue.Source{
		ID: "loan",
		Access: func(context.Context, string) (reviewqueue.Access, error) {
			calls++
			return reviewqueue.Access{Allowed: true}, nil
		},
	}
	if _, err := s.sourceAccess(context.Background(), "a", source, false); err != nil {
		t.Fatal(err)
	}
	if _, err := s.sourceAccess(context.Background(), "a", source, false); err != nil {
		t.Fatal(err)
	}
	if calls != 1 {
		t.Fatalf("cached access calls = %d, want 1", calls)
	}
	if _, err := s.sourceAccess(context.Background(), "a", source, true); err != nil {
		t.Fatal(err)
	}
	if calls != 1 {
		t.Fatalf("shared list access calls = %d, want 1", calls)
	}
	if _, err := s.sourceAccess(context.Background(), "b", source, false); err != nil {
		t.Fatal(err)
	}
	if calls != 2 {
		t.Fatalf("cross-account access calls = %d, want 2", calls)
	}
}

func TestSourceAccessCacheSeparatesExplicitIndexScope(t *testing.T) {
	baseCalls, indexCalls := 0, 0
	s := &Service{AccessCacheTTL: time.Minute, accessCache: map[string]accessCacheEntry{}}
	source := reviewqueue.Source{
		ID: "exchange",
		Access: func(context.Context, string) (reviewqueue.Access, error) {
			baseCalls++
			return reviewqueue.Access{Allowed: true}, nil
		},
		IndexAccess: func(context.Context, string) (reviewqueue.Access, error) {
			indexCalls++
			return reviewqueue.Access{Allowed: true}, nil
		},
	}
	if _, err := s.sourceAccess(context.Background(), "a", source, false); err != nil {
		t.Fatal(err)
	}
	if _, err := s.sourceAccess(context.Background(), "a", source, true); err != nil {
		t.Fatal(err)
	}
	if _, err := s.sourceAccess(context.Background(), "a", source, true); err != nil {
		t.Fatal(err)
	}
	if baseCalls != 1 || indexCalls != 1 {
		t.Fatalf("scoped access calls = base %d, index %d; want 1/1", baseCalls, indexCalls)
	}
}

func TestIndexOnlySourceFallsBackWithoutCallingMissingLegacyQuery(t *testing.T) {
	s := &Service{Sources: []reviewqueue.Source{{
		ID:        "future",
		IndexOnly: true,
		Access: func(context.Context, string) (reviewqueue.Access, error) {
			return reviewqueue.Access{Allowed: true}, nil
		},
	}}}
	result, err := s.List(context.Background(), "manager", reviewqueue.Filter{View: "pending"}, "")
	if err != nil || len(result.Unavailable) != 1 || result.Unavailable[0] != "future" || result.SourceStatus["future"] != "unavailable" {
		t.Fatalf("index-only legacy fallback = %+v, err=%v", result, err)
	}
}

func TestIndexOnlyDetailFailsClosedWithoutLegacyAdapter(t *testing.T) {
	s := &Service{Sources: []reviewqueue.Source{{
		ID:        "future",
		IndexOnly: true,
		Access: func(context.Context, string) (reviewqueue.Access, error) {
			return reviewqueue.Access{Allowed: true}, nil
		},
	}}}
	if _, err := s.Detail(context.Background(), "manager", "future", "7"); !errors.Is(err, store.ErrUnavailable) {
		t.Fatalf("index-only detail error = %v, want store unavailable", err)
	}
}

func TestMergePaginationPermissionAndPartialFailure(t *testing.T) {
	ctx := context.Background()
	s := &Service{}
	now := time.Now().UTC().Truncate(time.Second)
	for _, name := range []string{"welfare", "exchange"} {
		name := name
		s.Sources = append(s.Sources, reviewqueue.Source{ID: name, Access: func(_ context.Context, u string) (reviewqueue.Access, error) {
			return reviewqueue.Access{Allowed: u == "manager"}, nil
		}, Query: func(_ context.Context, _ string, f reviewqueue.Filter, p reviewqueue.Position, n int) (reviewqueue.Page, error) {
			out := reviewqueue.Page{Items: []reviewqueue.Item{}, Counts: map[string]int64{"pending": 40}}
			for i := int64(1); i <= 40; i++ {
				v := reviewqueue.Item{Source: name, ID: i, Time: now}
				if !p.Time.IsZero() && (name < p.Source || name == p.Source && i <= p.ID) {
					continue
				}
				out.Items = append(out.Items, v)
				if len(out.Items) == n {
					break
				}
			}
			return out, nil
		}})
	}
	f := reviewqueue.Filter{View: "pending"}
	token := ""
	seen := map[string]bool{}
	for {
		p, e := s.List(ctx, "manager", f, token)
		if e != nil {
			t.Fatal(e)
		}
		if p.Counts["pending"] != 80 {
			t.Fatal(p.Counts)
		}
		for _, i := range p.Items {
			k := fmt.Sprint(i.Source, i.ID)
			if seen[k] {
				t.Fatal("duplicate", k)
			}
			seen[k] = true
		}
		token = p.Next
		if token == "" {
			break
		}
		if len(seen) > 80 {
			t.Fatal("loop")
		}
	}
	if len(seen) != 80 {
		t.Fatal("missing", len(seen))
	}
	if _, e := s.List(ctx, "member", f, ""); !errors.Is(e, pgx.ErrNoRows) {
		t.Fatal("permission", e)
	}
	if _, e := s.List(ctx, "manager", reviewqueue.Filter{View: "pending", Sort: "amount_desc"}, ""); !errors.Is(e, ErrInvalid) {
		t.Fatal("sort validation", e)
	}
	p, _ := s.List(ctx, "manager", f, "")
	f.Kind = "solo"
	if _, e := s.List(ctx, "manager", f, p.Next); !errors.Is(e, ErrInvalid) {
		t.Fatal("cursor filters", e)
	}
	s.Sources[0].Query = func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
		return reviewqueue.Page{}, errors.New("down")
	}
	p, e := s.List(ctx, "manager", reviewqueue.Filter{View: "pending"}, "")
	if e != nil || len(p.Unavailable) != 1 || p.Next != "" || len(p.Items) == 0 {
		t.Fatalf("partial page %+v %v", p, e)
	}
	if _, e = s.Detail(ctx, "manager", "unknown", "1"); !errors.Is(e, pgx.ErrNoRows) {
		t.Fatal(e)
	}
}

func TestListSortsByID(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	s := &Service{Sources: []reviewqueue.Source{{
		ID: "welfare",
		Access: func(context.Context, string) (reviewqueue.Access, error) {
			return reviewqueue.Access{Allowed: true}, nil
		},
		Query: func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
			items := make([]reviewqueue.Item, 0, 31)
			for i := int64(1); i <= 31; i++ {
				items = append(items, reviewqueue.Item{Source: "welfare", ID: i, Time: now})
			}
			return reviewqueue.Page{Items: items, Counts: map[string]int64{}}, nil
		},
	}}}
	p, err := s.List(context.Background(), "manager", reviewqueue.Filter{View: "pending", Sort: "id_asc"}, "")
	if err != nil || len(p.Items) != 30 || p.Items[0].ID != 1 || p.Items[29].ID != 30 || p.Next == "" {
		t.Fatalf("ascending ID sort: %+v %v", p.Items, err)
	}
	if _, err = s.List(context.Background(), "manager", reviewqueue.Filter{View: "pending", Sort: "id_asc"}, p.Next); err != nil {
		t.Fatalf("ascending ID cursor: %v", err)
	}
	p, err = s.List(context.Background(), "manager", reviewqueue.Filter{View: "pending", Sort: "id_desc"}, "")
	if err != nil || len(p.Items) != 30 || p.Items[0].ID != 31 || p.Items[29].ID != 2 {
		t.Fatalf("descending ID sort: %+v %v", p.Items, err)
	}
}

func TestListReusesSourceAccessForAuthorizedQuery(t *testing.T) {
	accessCalls, queryCalls, authorizedCalls := 0, 0, 0
	s := &Service{Sources: []reviewqueue.Source{{
		ID: "welfare",
		Access: func(context.Context, string) (reviewqueue.Access, error) {
			accessCalls++
			return reviewqueue.Access{Allowed: true, Corporations: []reviewqueue.Option{{ID: "10"}}}, nil
		},
		Query: func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
			queryCalls++
			return reviewqueue.Page{}, nil
		},
		QueryAuthorized: func(_ context.Context, _ string, _ reviewqueue.Filter, _ reviewqueue.Position, _ int, access reviewqueue.Access) (reviewqueue.Page, error) {
			authorizedCalls++
			if !access.Allowed || len(access.Corporations) != 1 {
				return reviewqueue.Page{}, errors.New("missing access result")
			}
			return reviewqueue.Page{Counts: map[string]int64{"pending": 1}}, nil
		},
	}}}

	result, err := s.List(context.Background(), "manager", reviewqueue.Filter{View: "pending"}, "")
	if err != nil {
		t.Fatal(err)
	}
	if accessCalls != 1 || queryCalls != 0 || authorizedCalls != 1 || result.Counts["pending"] != 1 {
		t.Fatalf("access=%d query=%d authorized=%d result=%+v", accessCalls, queryCalls, authorizedCalls, result)
	}
}

func TestNameProjectionFailureDoesNotHideQueue(t *testing.T) {
	s := &Service{
		Names: func(context.Context, []string) (map[string]string, error) {
			return nil, errors.New("name projection unavailable")
		},
		Sources: []reviewqueue.Source{{
			ID: "exchange",
			Access: func(context.Context, string) (reviewqueue.Access, error) {
				return reviewqueue.Access{Allowed: true}, nil
			},
			Query: func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
				return reviewqueue.Page{
					Items:  []reviewqueue.Item{{Source: "exchange", ID: 1, Account: "account-1", Recipient: "recipient-1"}},
					Counts: map[string]int64{"pending": 1},
				}, nil
			},
		}},
	}
	result, err := s.List(context.Background(), "manager", reviewqueue.Filter{View: "pending"}, "")
	if err != nil || len(result.Items) != 1 || result.Counts["pending"] != 1 || result.Items[0].Applicant != "" || result.Items[0].Recipient != "recipient-1" {
		t.Fatalf("name projection failure hid queue: result=%+v err=%v", result, err)
	}
}

func TestIndexedApplicantOnlyUsesAccountNickname(t *testing.T) {
	for _, nickname := range []string{"  北辰  ", "", "  ", "Pilot A"} {
		s := &Service{
			UseIndex: true,
			index: dualReadIndex{page: store.Result{
				Items: []reviewqueue.Item{
					{Source: "welfare", ID: 1, Account: "a", Applicant: "Old name", Recipient: "Pilot A"},
					{Source: "welfare", ID: 2, Account: "a", Recipient: "Pilot B"},
				},
			}},
			Sources: []reviewqueue.Source{{
				ID: "welfare", IndexOnly: true,
				Access: func(context.Context, string) (reviewqueue.Access, error) {
					return reviewqueue.Access{Allowed: true}, nil
				},
			}},
			Names: func(_ context.Context, ids []string) (map[string]string, error) {
				if len(ids) != 1 || ids[0] != "a" {
					t.Fatalf("unexpected account IDs: %v", ids)
				}
				return map[string]string{"a": nickname}, nil
			},
		}
		result, err := s.List(t.Context(), "manager", reviewqueue.Filter{View: "pending"}, "")
		if err != nil || len(result.Items) != 2 {
			t.Fatalf("indexed list: %+v err=%v", result, err)
		}
		for i, pilot := range []string{"Pilot A", "Pilot B"} {
			if result.Items[i].Applicant != strings.TrimSpace(nickname) || result.Items[i].Recipient != pilot {
				t.Fatalf("nickname %q: %+v", nickname, result.Items[i])
			}
		}
	}
}

func TestListUsesAccountDisplayNameProjection(t *testing.T) {
	s := &Service{
		Names: func(_ context.Context, ids []string) (map[string]string, error) {
			if len(ids) != 1 || ids[0] != "account-1" {
				t.Fatalf("name projection ids = %v", ids)
			}
			return map[string]string{"account-1": "舰队昵称"}, nil
		},
		Sources: []reviewqueue.Source{{
			ID: "exchange",
			Access: func(context.Context, string) (reviewqueue.Access, error) {
				return reviewqueue.Access{Allowed: true}, nil
			},
			Query: func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
				return reviewqueue.Page{
					Items:  []reviewqueue.Item{{Source: "exchange", ID: 1, Account: "account-1", Applicant: "角色名", Recipient: "接收角色"}},
					Counts: map[string]int64{"pending": 1},
				}, nil
			},
		}},
	}
	result, err := s.List(context.Background(), "manager", reviewqueue.Filter{View: "pending"}, "")
	if err != nil || len(result.Items) != 1 || result.Items[0].Applicant != "舰队昵称" {
		t.Fatalf("account display name was not used: result=%+v err=%v", result, err)
	}
}

func TestLegacyListAddsSourceProjectionMetadata(t *testing.T) {
	now := time.Unix(20, 0).UTC()
	s := &Service{Sources: []reviewqueue.Source{{
		ID:           "future",
		Capabilities: reviewqueue.Capabilities{DetailKind: "future-review"},
		Access: func(context.Context, string) (reviewqueue.Access, error) {
			return reviewqueue.Access{Allowed: true}, nil
		},
		Query: func(context.Context, string, reviewqueue.Filter, reviewqueue.Position, int) (reviewqueue.Page, error) {
			return reviewqueue.Page{Items: []reviewqueue.Item{{Source: "future", ID: 9, Version: 4, Account: "a", Time: now}}}, nil
		},
	}}}
	result, err := s.List(context.Background(), "manager", reviewqueue.Filter{View: "pending"}, "")
	if err != nil || len(result.Items) != 1 {
		t.Fatalf("metadata list = %+v, err=%v", result, err)
	}
	item := result.Items[0]
	if item.SummaryVersion != 4 || item.DetailKind != "future-review" || item.SourceStatus != "available" || item.Stale {
		t.Fatalf("item metadata = %+v", item)
	}
	if result.SourceStatus["future"] != "available" {
		t.Fatalf("source status = %+v", result.SourceStatus)
	}
}

func TestContextWithoutPeopleSkipsExpensiveApplicantProjection(t *testing.T) {
	peopleCalls := 0
	s := &Service{Sources: []reviewqueue.Source{{
		ID: "welfare",
		Access: func(context.Context, string) (reviewqueue.Access, error) {
			return reviewqueue.Access{Allowed: true}, nil
		},
		People: func(context.Context, string) ([]string, error) {
			peopleCalls++
			return []string{"account-1"}, nil
		},
	}}}
	result, err := s.ContextWithOptions(context.Background(), "manager", false)
	if err != nil || !result.Allowed || len(result.People) != 0 || peopleCalls != 0 {
		t.Fatalf("light context unexpectedly loaded people: result=%+v calls=%d err=%v", result, peopleCalls, err)
	}
	result, err = s.ContextWithOptions(context.Background(), "manager", true)
	if err != nil || len(result.People) != 0 || peopleCalls != 1 {
		t.Fatalf("full context did not load people: result=%+v calls=%d err=%v", result, peopleCalls, err)
	}
}

func TestContextShellUsesLightweightSourceAccess(t *testing.T) {
	fullCalls, shellCalls := 0, 0
	s := &Service{Sources: []reviewqueue.Source{{
		ID: "welfare",
		Access: func(context.Context, string) (reviewqueue.Access, error) {
			fullCalls++
			return reviewqueue.Access{Allowed: true, Corporations: []reviewqueue.Option{{ID: "1", Name: "Corp"}}, Accounts: []string{"account-1"}}, nil
		},
		ContextAccess: func(context.Context, string) (reviewqueue.Access, error) {
			shellCalls++
			return reviewqueue.Access{Allowed: true, Corporations: []reviewqueue.Option{{ID: "1", Name: "Corp"}}}, nil
		},
		People: func(context.Context, string) ([]string, error) { return []string{"account-1"}, nil },
	}}}
	light, err := s.ContextWithOptions(context.Background(), "manager", false)
	if err != nil || !light.Allowed || len(light.Corporations) != 1 || shellCalls != 1 || fullCalls != 0 {
		t.Fatalf("light context = %+v, shell=%d full=%d err=%v", light, shellCalls, fullCalls, err)
	}
	full, err := s.ContextWithOptions(context.Background(), "manager", true)
	if err != nil || !full.Allowed || shellCalls != 1 || fullCalls != 1 {
		t.Fatalf("full context = %+v, shell=%d full=%d err=%v", full, shellCalls, fullCalls, err)
	}
}

func TestCompareResultsDetectsPageAndCountDrift(t *testing.T) {
	base := Result{Items: []reviewqueue.Item{{Source: "welfare", ID: 1, Version: 2, Account: "a", State: "submitted", Status: "submitted", Time: time.Unix(10, 0).UTC()}}, Counts: map[string]int64{"pending": 1}}
	if reason := compareResults(base, base); reason != "" {
		t.Fatalf("equal results reported as drift: %s", reason)
	}
	changed := base
	changed.Counts = map[string]int64{"pending": 2}
	if reason := compareResults(base, changed); reason != "count_pending" {
		t.Fatalf("count drift reason = %q", reason)
	}
	changed = base
	changed.Items = []reviewqueue.Item{}
	if reason := compareResults(base, changed); reason != "item_count" {
		t.Fatalf("page drift reason = %q", reason)
	}
	changed = base
	changed.Next = "next"
	if reason := compareResults(base, changed); reason != "next_cursor" {
		t.Fatalf("cursor drift reason = %q", reason)
	}
	changed = base
	changed.Unavailable = []string{"loan"}
	if reason := compareResults(base, changed); reason != "unavailable_count" {
		t.Fatalf("unavailable drift reason = %q", reason)
	}
	changed = base
	changed.Items = []reviewqueue.Item{{Source: "welfare", ID: 1, Version: 2, Account: "a", State: "submitted", Status: "approved", Time: time.Unix(10, 0).UTC()}}
	if reason := compareResults(base, changed); reason != "item_0_status" {
		t.Fatalf("item status drift reason = %q", reason)
	}
	changed = base
	changed.Items = []reviewqueue.Item{{Source: "welfare", ID: 1, Version: 2, Account: "a", State: "submitted", Status: "submitted", Time: time.Unix(10, 0).UTC(), Actions: []string{"approve"}}}
	if reason := compareResults(base, changed); reason != "item_0_actions" {
		t.Fatalf("item actions drift reason = %q", reason)
	}
}

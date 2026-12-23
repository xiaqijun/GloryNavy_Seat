package attendance

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
)

func TestDirectoryStatsGateAndPage(t *testing.T) {
	s := &Service{Administrator: func(_ context.Context, actor string) (bool, error) { return actor == manager, nil }}
	for _, tc := range []struct {
		actor, query string
		status       int
	}{
		{member, "user_id=" + manager, 404},
		{manager, "", 400}, {manager, "user_id=x", 400},
		{manager, "user_id=" + member + "&user_id=" + member, 400},
		{manager, strings.Repeat("user_id="+member+"&", 26), 400},
	} {
		h := Handler{Service: s, User: func(*http.Request) string { return tc.actor }}
		w := httptest.NewRecorder()
		h.directoryStats(w, httptest.NewRequest("GET", "/directory-stats?"+tc.query, nil))
		if w.Code != tc.status {
			t.Fatalf("%d: %s", w.Code, w.Body.String())
		}
	}
}

func TestDirectoryStatsScopeAndPAP(t *testing.T) {
	s, e := papFixture(t)
	ctx := context.Background()
	if err := s.SetPAP(ctx, manager, e.ID, PAPChange{Version: e.Version, RequestKey: "11111111-1111-4111-8111-111111111201", Points: 2, Reason: "统一发放"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Pool.Exec(ctx, "UPDATE attendance_events SET starts_at=now() WHERE id=$1", e.ID); err != nil {
		t.Fatal(err)
	}
	s.Administrator = func(_ context.Context, actor string) (bool, error) { return actor == manager, nil }
	s.ReportBindings = func(ctx context.Context, actor, id string, corp int64) ([]Binding, error) {
		if actor != manager || corp != 0 {
			t.Fatal("incorrect user scope")
		}
		return s.Own(ctx, id)
	}
	s.AlliancePAPMemberNames = func(_ context.Context, users []string) (map[string]string, error) {
		if len(users) != 2 {
			t.Fatal("name lookup for an unbound account")
		}
		return map[string]string{manager: "FC"}, nil
	}
	f := s.EVE.(*fakeEVE)
	f.data.Characters = []eve.OnlineCharacter{{ID: 1, State: "unknown"}, {ID: 2, State: "online"}, {ID: 4, State: "offline"}}
	ids := []string{manager, member, "33333333-3333-4333-8333-333333333333"}
	got, err := s.directoryStats(ctx, manager, ids)
	if err != nil || len(got) != 2 || got[0].Name != "FC" || got[0].Online == nil || !*got[0].Online || got[1].Online == nil || *got[1].Online ||
		got[0].PAP == nil || *got[0].PAP != 4 || got[1].PAP == nil || *got[1].PAP != 2 {
		t.Fatal(got, err)
	}
	f.data.Characters = []eve.OnlineCharacter{{ID: 1, State: "offline"}, {ID: 4, State: "reauthorize"}}
	if _, err = s.Pool.Exec(ctx, "UPDATE attendance_events SET starts_at=now()-interval '40 days' WHERE id=$1", e.ID); err != nil {
		t.Fatal(err)
	}
	got, err = s.directoryStats(ctx, manager, ids)
	if err != nil || len(got) != 2 || got[0].Online != nil || got[1].Online != nil || got[0].PAP == nil || *got[0].PAP != 0 {
		t.Fatal("missing samples or previous month", got, err)
	}
	s.Corporations = func(context.Context, string) ([]Corporation, error) { return nil, nil }
	got, err = s.directoryStats(ctx, manager, ids)
	if err != nil || len(got) != 2 || got[0].PAP != nil {
		t.Fatal("no matching corporations must not report zero", got, err)
	}
	s.Corporations = func(context.Context, string) ([]Corporation, error) { return []Corporation{{20, "Other"}}, nil }
	if _, err := s.directoryStats(ctx, manager, ids); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatal("unauthorized corporation", err)
	}
	s.Corporations = func(context.Context, string) ([]Corporation, error) { return nil, nil }
	s.Bindings = func(context.Context, pgx.Tx, []int64) ([]Binding, error) { return nil, nil }
	if _, err := s.directoryStats(ctx, manager, ids); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatal("binding changed", err)
	}
}

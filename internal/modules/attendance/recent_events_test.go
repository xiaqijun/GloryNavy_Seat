package attendance

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func requestEventList(t *testing.T, s *Service, actor, query string, code int) string {
	t.Helper()
	h := Handler{Service: s, User: func(*http.Request) string { return actor }}
	rec := httptest.NewRecorder()
	h.list(rec, httptest.NewRequest(http.MethodGet, "/events"+query, nil))
	if rec.Code != code {
		t.Fatalf("%s: status %d, body %s", query, rec.Code, rec.Body.String())
	}
	return rec.Body.String()
}

func TestRecentEventsRequestScope(t *testing.T) {
	s := &Service{Manage: func(_ context.Context, user string, corp int64) (bool, error) {
		if user != member || corp != 10 {
			t.Fatalf("wrong permission check %s/%d", user, corp)
		}
		return false, nil
	}}
	for _, query := range []string{
		"?recent_corporation_id=", "?recent_corporation_id=01", "?recent_corporation_id=-1",
		"?recent_corporation_id=10&before=1", "?recent_corporation_id=10&recent_corporation_id=20",
	} {
		requestEventList(t, s, member, query, http.StatusBadRequest)
	}
	requestEventList(t, s, member, "?recent_corporation_id=10", http.StatusNotFound)
}

func TestRecentEventsProjectionAndLegacyList(t *testing.T) {
	s, _ := attendanceFixture(t)
	ctx := context.Background()
	empty := requestEventList(t, s, manager, "?recent_corporation_id=10", http.StatusOK)
	if !strings.Contains(empty, `"events":[]`) {
		t.Fatal(empty)
	}
	e := createTestEvent(t, s)
	_, err := s.SaveFleetNotice(ctx, manager, e.ID, FleetNoticeInput{
		SolarSystem: "Jita", Doctrine: "Fleet", Commander: "Lead", Details: "private details", MeetingPoint: "private place",
		RequestKey: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Change(ctx, manager, e.ID, "capture", Change{Version: e.Version, SourceID: 1,
		RequestKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"}); err != nil {
		t.Fatal(err)
	}
	for _, user := range []string{member, manager} {
		body := requestEventList(t, s, user, "", http.StatusOK)
		if !strings.Contains(body, `"participants":2`) || strings.Contains(body, "Jita") || strings.Contains(body, "commander") {
			t.Fatal("historical lists must not expose notice fields", body)
		}
	}
	requestEventList(t, s, member, "?recent_corporation_id=10", http.StatusNotFound)
	requestEventList(t, s, manager, "?recent_corporation_id=20", http.StatusNotFound)
	_, err = s.Pool.Exec(ctx, `INSERT INTO attendance_events(corporation_id,title,starts_at,created_by,request_key)
		SELECT 10,'old',now()-interval '40 days',$1::uuid,gen_random_uuid() FROM generate_series(1,12)
		UNION ALL SELECT 10,'future',now()+interval '1 day',$1,gen_random_uuid()
		UNION ALL SELECT 20,'foreign',now(),$1,gen_random_uuid()`, manager)
	if err != nil {
		t.Fatal(err)
	}
	body := requestEventList(t, s, manager, "?recent_corporation_id=10", http.StatusOK)
	var response struct{ Data recentEventList }
	if err := json.Unmarshal([]byte(body), &response); err != nil {
		t.Fatal(err)
	}
	items := response.Data.Events
	if response.Data.NextCursor != "" || len(items) != 11 || strings.Contains(body, "private") {
		t.Fatal(body)
	}
	if first := items[0]; first.ID != e.ID || first.State != "open" || !first.CanManage || first.Participants != 2 ||
		first.SolarSystem != "Jita" || first.Doctrine != "Fleet" || first.Commander != "Lead" {
		t.Fatal(first)
	}
	for i := 1; i < len(items); i++ {
		if items[i].Title != "old" || items[i].SolarSystem != "" || (i > 1 && items[i].ID >= items[i-1].ID) {
			t.Fatal("unexpected recent order or scope", items)
		}
	}
}

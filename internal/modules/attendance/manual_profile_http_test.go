package attendance

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"glorynavy.local/seat/internal/modules/eve"
)

type unavailableProfiles struct{ Gateway }

func (unavailableProfiles) ActivityProfiles(context.Context, []int64) ([]eve.FleetMember, error) {
	return nil, errors.New("profile lookup failed")
}
func TestManualProfileFailureMessage(t *testing.T) {
	s, e := papFixture(t)
	s.EVE = unavailableProfiles{s.EVE}
	h := Handler{Service: s, User: func(*http.Request) string { return manager }}
	router := chi.NewRouter()
	router.Post("/events/{id}/manual", h.change("manual"))
	body := fmt.Sprintf(`{"version":"%d","character_id":"999","reason":"late arrival","present":true,"request_key":"71111111-1111-4111-8111-111111111301"}`, e.Version)
	req := httptest.NewRequest("POST", fmt.Sprintf("/events/%d/manual", e.ID), strings.NewReader(body))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	got := rec.Body.String()
	if rec.Code != http.StatusUnprocessableEntity || !strings.Contains(got, "fleet_unavailable") || !strings.Contains(got, "请检查角色 ID") || strings.Contains(got, "身处舰队") {
		t.Fatalf("unexpected manual lookup response: %d %s", rec.Code, got)
	}
}

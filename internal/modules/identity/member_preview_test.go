package identity

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"glorynavy.local/seat/internal/httpapi"
	"glorynavy.local/seat/internal/testutil"
)

func TestMemberPreviewSession(t *testing.T) {
	users := New(testutil.Database(t))
	sign := func(id int64) (string, string) {
		t.Helper()
		token, err := users.SignIn(context.Background(), id, "Pilot", "owner", "")
		if err != nil {
			t.Fatal(err)
		}
		s, err := users.Session(context.Background(), token)
		if err != nil || s == nil {
			t.Fatal("missing test session")
		}
		return token, s.UserID
	}
	pilot, allowed := sign(101)
	other, _ := sign(202)
	h := Handler{Service: users, Origin: "https://example.test", Secure: true}
	check := func(token string, want bool) {
		t.Helper()
		r := httptest.NewRequest(http.MethodGet, "/api/v1/identity/session?member_preview=true", nil)
		if token != "" {
			r.AddCookie(&http.Cookie{Name: httpapi.SessionCookie, Value: token})
		}
		w := httptest.NewRecorder()
		h.current(w, r)
		var result struct {
			Data struct {
				Authenticated bool `json:"authenticated"`
				Preview       bool `json:"member_preview"`
			} `json:"data"`
		}
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &result) != nil ||
			result.Data.Authenticated != (token != "") || result.Data.Preview != want {
			t.Fatalf("unexpected preview decision (status %d, want %v)", w.Code, want)
		}
	}
	check(pilot, false)
	h.MemberPreview = func(id string) bool { return id == allowed }
	check("", false)
	check(other, false)
	check(pilot, true)
	h.MemberPreview = nil
	check(pilot, false)
}

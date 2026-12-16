package app

import (
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"glorynavy.local/seat/internal/config"
	"glorynavy.local/seat/internal/httpapi"
	"glorynavy.local/seat/internal/modules/community"
)

// Keep the original sessions throughout an enable/withdraw cycle. Boot a new
// host at each step, as the production service reloads configuration on start.
func TestMemberPreviewRollout(t *testing.T) {
	f := newCleanupFixture(t)
	adminToken, admin := f.sign(t, 101)
	memberToken, member := f.sign(t, 202)
	for _, id := range []string{admin.UserID, member.UserID} {
		if _, err := community.New(f.pool).Update(t.Context(), id, "123456", "QA "+id, "0"); err != nil {
			t.Fatal(err)
		}
	}
	if err := f.acl.SetAdministrator(t.Context(), admin.UserID, true); err != nil {
		t.Fatal(err)
	}
	t.Setenv("DATABASE_URL", "postgres://dev@localhost/test")
	t.Setenv("PUBLIC_ORIGIN", "https://example.test")
	t.Setenv("EVE_CLIENT_ID", "")
	t.Setenv("EVE_CLIENT_SECRET", "")
	t.Setenv("EVE_TOKEN_KEY", base64.StdEncoding.EncodeToString(make([]byte, 32)))
	t.Setenv("MODULES", "system,identity,eve,access,community,attendance,structures,exchange,fittings,skills,wallet,market,courier,lp,feedback,approval,sentry,reminder,welfare,loan")

	for _, phase := range []struct {
		name, allowed string
	}{
		{"disabled", ""},
		{"one-admin", admin.UserID},
		{"one-member", member.UserID},
		{"withdrawn", ""},
	} {
		t.Run(phase.name, func(t *testing.T) {
			t.Setenv("MEMBER_PREVIEW_ACCOUNTS", phase.allowed)
			cfg, err := config.Load()
			if err != nil {
				t.Fatal(err)
			}
			host, err := New(f.pool, slog.New(slog.NewTextHandler(io.Discard, nil)), "test", cfg.Modules, AuthConfig{
				Origin: cfg.PublicOrigin, TokenKey: cfg.EVETokenKey, MemberPreview: cfg.MemberPreview,
			})
			if err != nil {
				t.Fatal(err)
			}
			// No workers or external calls. Use the same server entry as the browser.
			request := func(path, token string, want int) *httptest.ResponseRecorder {
				t.Helper()
				r := httptest.NewRequest(http.MethodGet, path, nil)
				if token != "" {
					r.AddCookie(&http.Cookie{Name: httpapi.SessionCookie, Value: token})
				}
				w := httptest.NewRecorder()
				host.ServeHTTP(w, r)
				if w.Code != want {
					t.Fatalf("%s: HTTP %d, want %d", path, w.Code, want)
				}
				return w
			}
			for _, user := range []struct {
				token, id string
				members   int
			}{
				{"", "", 401}, {memberToken, member.UserID, 403}, {adminToken, admin.UserID, 200},
			} {
				w := request("/api/v1/identity/session", user.token, 200)
				var result struct {
					Data struct {
						Authenticated bool `json:"authenticated"`
						Preview       bool `json:"member_preview"`
					} `json:"data"`
				}
				want := user.id != "" && user.id == phase.allowed
				if json.Unmarshal(w.Body.Bytes(), &result) != nil ||
					result.Data.Authenticated != (user.id != "") || result.Data.Preview != want ||
					!strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
					t.Fatal("incorrect session, preview decision or cache header")
				}
				if !want && phase.allowed != "" && strings.Contains(w.Body.String(), phase.allowed) {
					t.Fatal("another account's trial identity was included")
				}
				request("/api/v1/access/members", user.token, user.members)
			}
		})
	}
}

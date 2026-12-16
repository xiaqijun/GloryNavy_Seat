package app

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"glorynavy.local/seat/internal/config"
	"glorynavy.local/seat/internal/httpapi"
	"glorynavy.local/seat/internal/modules/community"
)

func TestAllMembersPreviewHTTP(t *testing.T) {
	t.Setenv("MEMBER_PREVIEW_ALL", "true")
	t.Setenv("MEMBER_PREVIEW_ACCOUNTS", "")
	t.Setenv("DATABASE_URL", "postgres://dev@localhost/test")
	t.Setenv("PUBLIC_ORIGIN", "https://example.test")
	t.Setenv("EVE_CLIENT_ID", "")
	t.Setenv("EVE_CLIENT_SECRET", "")
	t.Setenv("MODULES", "system,identity,eve,access,community")
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	f := newCleanupFixture(t)
	host, err := New(f.pool, slog.New(slog.NewTextHandler(io.Discard, nil)), "test", cfg.Modules,
		AuthConfig{Origin: cfg.PublicOrigin, MemberPreview: cfg.MemberPreview})
	if err != nil {
		t.Fatal(err)
	}
	for _, actor := range []struct {
		id     int64
		status int
	}{{0, 401}, {101, 200}, {202, 403}} {
		var token string
		if actor.id != 0 {
			value, user := f.sign(t, actor.id)
			token = value
			if _, err := community.New(f.pool).Update(t.Context(), user.UserID, "123456", "QA "+user.UserID, "0"); err != nil {
				t.Fatal(err)
			}
			if actor.id == 101 {
				if err := f.acl.SetAdministrator(t.Context(), user.UserID, true); err != nil {
					t.Fatal(err)
				}
			}
		}
		get := func(path string) *httptest.ResponseRecorder {
			req := httptest.NewRequest(http.MethodGet, path, nil)
			if token != "" {
				req.AddCookie(&http.Cookie{Name: httpapi.SessionCookie, Value: token})
			}
			w := httptest.NewRecorder()
			host.ServeHTTP(w, req)
			return w
		}
		r := get("/api/v1/identity/session")
		var state struct {
			Data struct {
				Preview bool `json:"member_preview"`
			} `json:"data"`
		}
		if r.Code != 200 || json.Unmarshal(r.Body.Bytes(), &state) != nil || state.Data.Preview != (actor.id != 0) {
			t.Fatalf("unexpected preview eligibility for test actor %d", actor.id)
		}
		if got := get("/api/v1/access/members").Code; got != actor.status {
			t.Fatalf("member access HTTP %d, want %d", got, actor.status)
		}
	}
}

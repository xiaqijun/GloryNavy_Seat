package app

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLocalStageEVEHost(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("requires a local PostgreSQL test database")
	}
	config, err := stageConfig("eve", "test-configuration-only", "no-provider-call")
	if err != nil {
		t.Fatal(err)
	}
	f := newCleanupFixture(t)
	host, err := New(f.pool, slog.New(slog.NewTextHandler(io.Discard, nil)), "stage-check", strings.Fields(stageModules), config)
	if err != nil {
		t.Fatal(err)
	}
	handler := stageRoutes("127.0.0.1:5211", t.TempDir(), host, nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest("GET", config.Origin+"/api/v1/eve/login-status", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"configured":true`) {
		t.Fatal("local login configuration unavailable", rec.Code)
	}
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest("GET", config.Origin+"/api/v1/identity/session", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"authenticated":false`) || !strings.Contains(rec.Body.String(), `"session":null`) {
		t.Fatalf("expected an anonymous session, status %d", rec.Code)
	}
}

func TestLocalStageConfig(t *testing.T) {
	demo, err := stageConfig("demo", "unused", "unused")
	if err != nil || demo.ClientID != "" || demo.ClientSecret != "" || demo.TokenKey != "" {
		t.Fatal("demo may not use SSO")
	}
	if _, err = stageConfig("eve", "", ""); err == nil {
		t.Fatal("missing application must not fall back to demo")
	}
	if _, err = stageConfig("other", "", ""); err == nil {
		t.Fatal("unknown mode")
	}
	login, err := stageConfig("eve", "example", "test-only")
	if err != nil || login.Origin == demo.Origin || login.TokenKey == "" || len(login.QQBotGroupOpenIDs) != 0 {
		t.Fatal("separate local login")
	}
}

func TestLocalStageRoutes(t *testing.T) {
	dist := t.TempDir()
	if err := os.Mkdir(filepath.Join(dist, "tooling"), 0700); err != nil {
		t.Fatal(err)
	}
	for path, body := range map[string]string{"index.html": "legacy", "member.html": "member", "tooling/member-stage.html": "demo"} {
		if err := os.WriteFile(filepath.Join(dist, path), []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	location := "/account"
	api := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/eve/callback" {
			http.Redirect(w, r, location, http.StatusSeeOther)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	const host = "127.0.0.1:5211"
	live := stageRoutes(host, dist, api, nil)
	demo := stageRoutes(host, dist, api, api)
	for _, tc := range []struct {
		h            http.Handler
		method, path string
		code         int
		body         string
	}{
		{live, "GET", "/", 303, ""}, {live, "GET", "/login", 200, "legacy"}, {live, "GET", "/wallet", 200, "legacy"},
		{live, "GET", "/member.html", 200, "member"}, {live, "POST", "/__stage/enter", 404, ""},
		{demo, "GET", "/", 200, "demo"}, {demo, "POST", "/__stage/enter", 204, ""},
		{demo, "GET", "/api/v1/identity/session", 204, ""}, {demo, "POST", "/api/v1/eve/login", 403, ""},
		{demo, "POST", "/api/v1/feedback/tickets", 204, ""}, {live, "POST", "/api/v1/feedback/tickets", 403, ""},
		{live, "POST", "/api/v1/eve/login", 204, ""}, {live, "POST", "/api/v1/identity/logout", 204, ""},
		{live, "POST", "/api/v1/reminder/send", 403, ""}, {demo, "POST", "/api/v1/community/qq/bot/settings", 403, ""},
		{demo, "POST", "/api/v1/fittings/library", 204, ""}, {demo, "PUT", "/api/v1/fittings/library/42", 204, ""},
		{demo, "POST", "/api/v1/skills/plans", 204, ""}, {demo, "PUT", "/api/v1/skills/plans/42", 204, ""},
		{demo, "POST", "/api/v1/fittings/library/42/save-to-game", 403, ""},
		{demo, "PUT", "/api/v1/sentry/time-pricing", 204, ""}, {live, "PUT", "/api/v1/sentry/time-pricing", 403, ""},
		{demo, "PUT", "/api/v1/community/qq/group/settings", 204, ""}, {live, "PUT", "/api/v1/community/qq/group/settings", 403, ""},
		{demo, "POST", "/api/v1/sentry/keys", 403, ""}, {live, "POST", "/api/v1/sentry/keys", 403, ""},
		{live, "POST", "/api/v1/fittings/library", 403, ""}, {live, "PUT", "/api/v1/skills/plans/42", 403, ""},
	} {
		w := httptest.NewRecorder()
		tc.h.ServeHTTP(w, httptest.NewRequest(tc.method, "http://"+host+tc.path, nil))
		if w.Code != tc.code || tc.body != "" && w.Body.String() != tc.body {
			t.Errorf("%s %s returned %d %q", tc.method, tc.path, w.Code, w.Body.String())
		}
	}
	for _, dest := range []string{"/account", "/account?merge=example", "/login?error=rejected", "/attendance", "/reminders"} {
		location = dest
		want := dest
		if dest == "/account" {
			want = "/member.html#/account"
		}
		w := httptest.NewRecorder()
		live.ServeHTTP(w, httptest.NewRequest("GET", "http://"+host+"/api/v1/eve/callback", nil))
		if w.Code != 303 || w.Header().Get("Location") != want {
			t.Errorf("wrong destination for %s", dest)
		}
	}
}

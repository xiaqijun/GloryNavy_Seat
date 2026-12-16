package app

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"glorynavy.local/seat/internal/httpapi"
)

func TestMemberSentryConnectionPersistence(t *testing.T) {
	f := newCleanupFixture(t)
	admin, session := f.sign(t, 101)
	member, other := f.sign(t, 202)
	f.exec(t, "INSERT INTO access_administrators(user_id) VALUES($1)", session.UserID)
	const origin = "https://example.test"
	secret := strings.Repeat("demo-only", 5)
	var checks atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/api/v1/integrations/seat/alert-consumption" || r.Header.Get("Authorization") != "Bearer "+secret {
			t.Error("unexpected service check")
			w.WriteHeader(http.StatusForbidden)
			return
		}
		checks.Add(1)
		_, _ = io.WriteString(w, `{"protocol_version":1,"enabled":false}`)
	}))
	defer upstream.Close()
	build := func() http.Handler {
		t.Helper()
		h, err := New(f.pool, slog.New(slog.NewTextHandler(io.Discard, nil)), "test",
			[]string{"system", "identity", "eve", "access", "sentry"}, AuthConfig{
				Origin: origin, TokenKey: base64.StdEncoding.EncodeToString(make([]byte, 32)),
				SentryIntegrationURL: upstream.URL, SentryIntegrationToken: secret,
			})
		if err != nil {
			t.Fatal(err)
		}
		return h
	}
	host := build()
	call := func(actor, csrf, method, body string, status int, version int64) {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1/sentry/connection", strings.NewReader(body))
		req.AddCookie(&http.Cookie{Name: httpapi.SessionCookie, Value: actor})
		req.Header.Set("Origin", origin)
		req.Header.Set("X-CSRF-Token", csrf)
		w := httptest.NewRecorder()
		host.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s: got %d, want %d", method, w.Code, status)
		}
		if strings.Contains(w.Body.String(), secret) || strings.Contains(w.Body.String(), "ciphertext") {
			t.Fatal("private settings returned to browser")
		}
		if status != http.StatusOK {
			return
		}
		var result struct {
			Data struct {
				Origin          string `json:"origin"`
				Revision        int64  `json:"revision"`
				TokenConfigured bool   `json:"token_configured"`
			} `json:"data"`
		}
		if json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Data.Origin != upstream.URL || result.Data.Revision != version || !result.Data.TokenConfigured {
			t.Fatal("unexpected connection metadata")
		}
	}
	body := fmt.Sprintf(`{"origin":%q,"revision":0}`, upstream.URL)
	call(member, "", "GET", "", 403, 0)
	call(member, other.CSRFToken, "PUT", body, 403, 0)
	call(admin, "", "GET", "", 200, 0)
	call(admin, "", "PUT", body, 403, 0)
	call(admin, session.CSRFToken, "PUT", body, 200, 1)
	host = build()
	call(admin, "", "GET", "", 200, 1)
	call(admin, session.CSRFToken, "PUT", body, 409, 0)
	call(admin, session.CSRFToken, "PUT", fmt.Sprintf(`{"origin":%q,"revision":1}`, upstream.URL), 200, 2)
	call(admin, "", "GET", "", 200, 2)
	if checks.Load() != 2 {
		t.Fatalf("expected one upstream check per accepted edit, got %d", checks.Load())
	}
}

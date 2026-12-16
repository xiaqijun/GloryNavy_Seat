package app

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const stageModules = "system identity eve access community attendance structures exchange fittings skills wallet market courier lp feedback approval sentry reminder welfare loan"

// TestMemberStage is an opt-in, local-only host. The demo picker and fixtures
// never compile into cmd/server and cannot be enabled in the EVE test host.
func TestMemberStage(t *testing.T) {
	mode := os.Getenv("SEAT_MEMBER_STAGE")
	if mode == "" {
		t.Skip("enable the local member stage explicitly")
	}
	dsn, err := url.Parse(os.Getenv("TEST_DATABASE_URL"))
	if err != nil || (dsn.Scheme != "postgres" && dsn.Scheme != "postgresql") || dsn.Hostname() != "127.0.0.1" || (dsn.RawQuery != "" && dsn.RawQuery != "sslmode=disable") {
		t.Fatal("use a dedicated loopback PostgreSQL test database")
	}
	auth, err := stageConfig(mode, os.Getenv("SEAT_STAGE_EVE_CLIENT_ID"), os.Getenv("SEAT_STAGE_EVE_CLIENT_SECRET"))
	if err != nil {
		t.Fatal(err)
	}
	address := strings.TrimPrefix(auth.Origin, "http://")
	listener, err := net.Listen("tcp4", address)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()

	dist := t.TempDir()
	buildCtx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(buildCtx, "node", "tooling/member-stage.mjs", dist, mode)
	cmd.Dir = filepath.Join("..", "..", "web")
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	cmd.Env = append(os.Environ(), "TEST_DATABASE_URL=", "SEAT_STAGE_EVE_CLIENT_ID=", "SEAT_STAGE_EVE_CLIENT_SECRET=")
	if err := cmd.Run(); err != nil {
		t.Fatal(err)
	}

	f := newCleanupFixture(t)
	var enter http.Handler
	if mode == "demo" {
		saved := http.DefaultTransport
		offline := saved.(*http.Transport).Clone()
		offline.DialContext = func(context.Context, string, string) (net.Conn, error) {
			return nil, errors.New("offline member stage")
		}
		http.DefaultTransport = offline
		defer func() { http.DefaultTransport = saved }()
		enter = seedStage(t, f, auth.Origin)
	}
	// This loopback-only test host is explicitly for previewing the member UI.
	auth.MemberPreview = func(string) bool { return true }
	host, err := New(f.pool, slog.New(slog.NewTextHandler(io.Discard, nil)), "stage-9.10", strings.Fields(stageModules), auth)
	if err != nil {
		t.Fatal(err)
	}
	// No Application.Run: workers, notification senders and periodic jobs stay off.
	mux := stageRoutes(address, dist, host, enter)
	srv := http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 45 * time.Second, IdleTimeout: 60 * time.Second}
	ctx, stop := signal.NotifyContext(t.Context(), os.Interrupt)
	defer stop()
	done := make(chan error, 1)
	go func() { done <- srv.Serve(listener) }()
	t.Log("Member stage ready", mode, auth.Origin)
	select {
	case err := <-done:
		t.Fatal(err)
	case <-ctx.Done():
	case <-time.After(4 * time.Hour):
	}
	shutdown, finish := context.WithTimeout(context.Background(), 15*time.Second)
	defer finish()
	if err := srv.Shutdown(shutdown); err != nil {
		_ = srv.Close()
		t.Fatal(err)
	}
}

func stageConfig(mode, id, secret string) (AuthConfig, error) {
	switch mode {
	case "demo":
		// A separate loopback IP keeps the browser's cookies separate from 127.0.0.1.
		return AuthConfig{Origin: "http://127.0.0.2:5210", QQBotGroupOpenIDs: []string{"LOCAL_STAGE_GROUP"}}, nil
	case "eve":
		if strings.TrimSpace(id) == "" || strings.TrimSpace(secret) == "" {
			return AuthConfig{}, errors.New("configure the dedicated stage EVE app")
		}
		var key [32]byte
		if _, err := rand.Read(key[:]); err != nil {
			return AuthConfig{}, err
		}
		return AuthConfig{Origin: "http://127.0.0.1:5211", ClientID: id, ClientSecret: secret, TokenKey: base64.StdEncoding.EncodeToString(key[:]), ESIUserAgent: "GloryNavy-LocalStage/9.10"}, nil
	default:
		return AuthConfig{}, errors.New("SEAT_MEMBER_STAGE must be demo or eve")
	}
}

func stageRoutes(address, dist string, api, enter http.Handler) http.Handler {
	files := http.FileServer(http.Dir(dist))
	mux := http.NewServeMux()
	if enter != nil {
		mux.Handle("POST /__stage/enter", enter)
	}
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		// Outbound delivery and background administration are outside the local exercise.
		if r.Method != "GET" && r.Method != "HEAD" && !stageWrite(r.URL.Path, enter != nil) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusForbidden)
			_, _ = io.WriteString(w, `{"error":{"code":"forbidden","message":"Local stage"}}`)
			return
		}
		if enter == nil && r.URL.Path == "/api/v1/eve/callback" {
			api.ServeHTTP(stageCallback{w}, r)
			return
		}
		api.ServeHTTP(w, r)
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		path := r.URL.Path
		if (r.Method != http.MethodGet && r.Method != http.MethodHead) || strings.HasPrefix(path, "/__stage/") {
			http.NotFound(w, r)
			return
		}
		if path == "/" || path == "/login" && enter != nil {
			if enter == nil {
				http.Redirect(w, r, "/member.html#/workspace", http.StatusSeeOther)
			} else {
				http.ServeFile(w, r, filepath.Join(dist, "tooling", "member-stage.html"))
			}
			return
		}
		if !strings.Contains(path, ".") && !strings.HasPrefix(path, "/assets/") {
			http.ServeFile(w, r, filepath.Join(dist, "index.html"))
			return
		}
		files.ServeHTTP(w, r)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != address {
			http.Error(w, "Local preview only", http.StatusMisdirectedRequest)
			return
		}
		w.Header().Set("X-Robots-Tag", "noindex, nofollow")
		w.Header().Set("Cache-Control", "no-store")
		// Keep Origin on same-site POST forms, including the EVE login form.
		w.Header().Set("Referrer-Policy", "same-origin")
		if enter != nil {
			w.Header().Set("Content-Security-Policy", "connect-src 'self'; img-src 'self' data: blob:; frame-ancestors 'none'; form-action 'self'")
		}
		mux.ServeHTTP(w, r)
	})
}

func stageWrite(path string, demo bool) bool {
	switch path {
	case "/api/v1/identity/logout", "/api/v1/community/profile":
		return true
	case "/api/v1/eve/login":
		return !demo
	case "/api/v1/community/qq/group/application", "/api/v1/community/qq/group/settings", "/api/v1/sentry/time-pricing":
		return demo
	}
	if demo {
		// Only local library and plan records. Never forward a save-to-game action.
		for _, collection := range []string{"/api/v1/fittings/library", "/api/v1/skills/plans"} {
			if path == collection {
				return true
			}
			if id, ok := strings.CutPrefix(path, collection+"/"); ok {
				return id != "" && strings.Trim(id, "0123456789") == ""
			}
		}
		for _, prefix := range []string{"identity", "feedback", "exchange", "access", "welfare", "loan", "wallet", "approval"} {
			if strings.HasPrefix(path, "/api/v1/"+prefix+"/") {
				return true
			}
		}
	}
	return false
}

// Keep the real SSO and all its cookie checks. Only change the final landing
// page of an ordinary successful login. Merge and failure URLs stay intact.
type stageCallback struct{ http.ResponseWriter }

func (w stageCallback) WriteHeader(status int) {
	if status == http.StatusSeeOther && w.Header().Get("Location") == "/account" {
		w.Header().Set("Location", "/member.html#/account")
	}
	w.ResponseWriter.WriteHeader(status)
}

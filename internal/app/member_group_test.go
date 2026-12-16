package app

import (
	"encoding/base64"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"glorynavy.local/seat/internal/httpapi"
	"glorynavy.local/seat/internal/modules/community"
)

func TestMemberGroupApplicationHost(t *testing.T) {
	f := newCleanupFixture(t)
	token, member := f.sign(t, 201)
	other, _ := f.sign(t, 202)
	svc := community.New(f.pool)
	// The gateway checks the enabled, persisted robot before looking up the applicant.
	key := base64.StdEncoding.EncodeToString(make([]byte, 32))
	if err := svc.SetQQBotConfigKey(key); err != nil {
		t.Fatal(err)
	}
	initial, err := svc.ListQQBotSettings(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = svc.SaveQQBotSettings(t.Context(), community.QQBotSettingsInput{
		AppID: "test-app", Secret: "test-only", Enabled: true, Revision: initial.Revision,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SaveQQGroupSettings(t.Context(), []community.QQGroupSetting{
		{GroupOpenID: "qa_enabled", Label: "QA", Enabled: true, JoinURL: "https://qm.qq.com/q/TestOnly"}, {GroupOpenID: "qa_disabled", Label: "Hidden"},
	}); err != nil {
		t.Fatal(err)
	}
	const origin = "https://example.test"
	h, err := New(f.pool, slog.New(slog.NewTextHandler(io.Discard, nil)), "test", []string{"system", "identity", "community"}, AuthConfig{Origin: origin, TokenKey: key})
	if err != nil {
		t.Fatal(err)
	}
	call := func(actor, method, path, body, csrf string, want int) string {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1/community/qq/group/"+path, strings.NewReader(body))
		if actor != "" {
			req.AddCookie(&http.Cookie{Name: httpapi.SessionCookie, Value: actor})
		}
		req.Header.Set("Origin", origin)
		req.Header.Set("X-CSRF-Token", csrf)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s: got %d, want %d", method, path, w.Code, want)
		}
		return w.Body.String()
	}
	const body = `{"group_openid":"qa_enabled"}`
	call("", "GET", "options", "", "", 401)
	call(token, "GET", "settings", "", "", 403)
	call(token, "GET", "applications", "", "", 403)
	call(token, "POST", "application", body, "", 403)
	if !strings.Contains(call(token, "POST", "application", body, member.CSRFToken, 409), "qq_profile_required") {
		t.Fatal("missing profile should require a QQ number")
	}
	if _, err = svc.Update(t.Context(), member.UserID, "123456", "QA Member", "0"); err != nil {
		t.Fatal(err)
	}
	options := call(token, "GET", "options", "", "", 200)
	if !strings.Contains(options, "qa_enabled") || !strings.Contains(options, "/q/TestOnly") || strings.Contains(options, "qa_disabled") {
		t.Fatal("wrong group options")
	}
	call(token, "POST", "application", `{"group_openid":"qa_disabled"}`, member.CSRFToken, 503)
	call(token, "POST", "application", body, member.CSRFToken, 201)
	if !strings.Contains(call(token, "POST", "application", body, member.CSRFToken, 409), "group_application_exists") {
		t.Fatal("duplicate application should be rejected")
	}
	if !strings.Contains(call(token, "GET", "application?group_openid=qa_enabled", "", "", 200), `"status":"pending"`) {
		t.Fatal("request missing")
	}
	if !strings.Contains(call(other, "GET", "application", "", "", 200), `"data":null`) {
		t.Fatal("other account should have no request")
	}
}

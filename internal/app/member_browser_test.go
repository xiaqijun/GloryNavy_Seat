package app

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"glorynavy.local/seat/internal/httpapi"
	"glorynavy.local/seat/internal/modules/access"
	"glorynavy.local/seat/internal/modules/community"
	"glorynavy.local/seat/internal/modules/identity"
)

// Run explicitly against a disposable local database. Only the test binary
// creates these accounts. No development login route or live EVE grant is needed.
func TestMemberBrowser(t *testing.T) {
	if os.Getenv("SEAT_MEMBER_BROWSER") != "1" {
		t.Skip("set SEAT_MEMBER_BROWSER=1 to run the browser suite")
	}
	dsn, err := url.Parse(os.Getenv("TEST_DATABASE_URL"))
	if err != nil || (dsn.Scheme != "postgres" && dsn.Scheme != "postgresql") || dsn.Hostname() != "127.0.0.1" || (dsn.RawQuery != "" && dsn.RawQuery != "sslmode=disable") {
		t.Fatal("use a dedicated test database on 127.0.0.1")
	}
	f := newCleanupFixture(t)
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Minute)
	defer cancel()
	adminToken, admin := f.sign(t, 101)
	memberToken, member := f.sign(t, 202)
	officerToken, officer := f.sign(t, 303)
	newbieToken, newbie := f.sign(t, 404)
	outsideToken, outside := f.sign(t, 505)
	preview := func(account string) bool {
		return account == admin.UserID || account == member.UserID || account == officer.UserID || account == newbie.UserID
	}
	for _, actor := range []*identity.Session{admin, member, officer, outside} {
		if _, err := community.New(f.pool).Update(ctx, actor.UserID, "123456", "QA "+actor.UserID, "0"); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := f.users.Complete(ctx, 203, "Pilot 203", "owner", memberToken, identity.LoginIntent{Kind: "link", UserID: member.UserID}, nil); err != nil {
		t.Fatal(err)
	}
	for _, id := range []int64{101, 202, 203, 303} {
		f.facts(t, id, 10)
	}
	f.exec(t, `UPDATE identity_corporation_cleanup SET corporation_ids=ARRAY[10,20]::bigint[]`)
	f.exec(t, `UPDATE eve_credentials SET scopes=array_append(scopes,'esi-wallet.read_character_wallet.v1')`)
	if err := f.acl.SetAdministrator(ctx, admin.UserID, true); err != nil {
		t.Fatal(err)
	}
	role, err := f.acl.SaveRole(ctx, "local-operator", access.Role{ID: "01994763-4111-7000-8000-111111111111", Name: "福利专员", Grants: []access.Grant{{Permission: "corporation.welfare"}}})
	if err != nil {
		t.Fatal(err)
	}
	if err = f.acl.Assign(ctx, "local-operator", officer.UserID, role.ID, true); err != nil {
		t.Fatal(err)
	}
	f.exec(t, `INSERT INTO eve_wallet_observations(owner_kind,owner_id,division,kind,record_id,source_character_id,owner_hash,observed_at,occurred_at,payload,entry_key)
 SELECT 'character',id,0,part,record,id,c.owner_hash,now(),now(),payload::jsonb || jsonb_build_object('date',now()),entry
 FROM (VALUES
 (202,'balance',0,'{"balance":1234567.89}',''),
 (203,'balance',0,'{"balance":10000.11}',''),
 (202,'journal',501,'{"amount":9000,"tax":1000,"tax_receiver_id":10,"balance":1234567.89,"ref_type":"bounty_prizes"}','a'),
 (203,'journal',502,'{"amount":8000,"balance":10000.11,"ref_type":"market_transaction"}','b'),
 (203,'journal',503,'{"amount":-350,"balance":2000.11,"ref_type":"brokers_fee"}','c')
 ) AS seed(id,part,record,payload,entry) JOIN eve_credentials c ON c.character_id=id`)
	f.exec(t, `UPDATE eve_credentials SET scopes=array_append(scopes,'esi-corporations.read_structures.v1') WHERE character_id=101`)
	f.exec(t, `UPDATE eve_role_snapshots SET roles=ARRAY['Director'] WHERE character_id=101`)
	f.exec(t, `INSERT INTO eve_structure_snapshots(character_id,generation,owner_hash,corporation_id,corporation_name,observed_at,valid_until,payload)
 SELECT character_id,grant_generation,owner_hash,10,'Corporation',now(),now()+interval '1 hour',
 jsonb_build_array(jsonb_build_object('corporation_id','10','corporation_name','Corporation','kind','upwell','id','7001',
 'name','QA 空间站','type_id','35832','solar_system_id','30000142','state','shield_vulnerable','fuel_expires',now()+interval '8 hours',
 'observed_at',now(),'source_character_id','101')) FROM eve_credentials WHERE character_id=101`)
	f.exec(t, `UPDATE exchange_shop_settings SET isk_per_coin=1000 WHERE singleton`)
	f.exec(t, `INSERT INTO exchange_rewards(type_id,quantity,isk_value,stock,enabled,name,content)
	 VALUES(34,1,1000,3,true,'QA 补给','{"fittings":[],"items":[{"type_id":"34","quantity":1}]}')`)
	f.exec(t, `INSERT INTO eve_contracts(owner_kind,owner_id,contract_id,source_character_id,source_generation,contract_type,status,payload)
 VALUES('character',202,9001,202,1,'item_exchange','outstanding','{"title":"QA 运输物资","price":50000}')`)
	f.exec(t, `INSERT INTO attendance_events(corporation_id,title,starts_at,created_by,request_key) VALUES
 (10,'QA 本团活动',now(),$1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 (20,'QA 外团活动',now(),$1,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')`, admin.UserID)

	// External quotes must exercise the unavailable state, never a real provider.
	saved := http.DefaultTransport
	offline := saved.(*http.Transport).Clone()
	offline.DialContext = func(context.Context, string, string) (net.Conn, error) {
		return nil, errors.New("external services disabled in browser test")
	}
	http.DefaultTransport = offline
	defer func() { http.DefaultTransport = saved }()
	// Exercise the same enabled single-group configuration as the member UI.
	// No gateway or queue is started. All external connections are disabled above.
	key := base64.StdEncoding.EncodeToString(make([]byte, 32))
	qq := community.New(f.pool)
	if err := qq.SetQQBotConfigKey(key); err != nil {
		t.Fatal(err)
	}
	initial, err := qq.ListQQBotSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := qq.SaveQQBotSettings(ctx, community.QQBotSettingsInput{
		AppID: "test-app", Secret: "test-only", Enabled: true, Revision: initial.Revision,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := qq.SaveQQGroupSettings(ctx, []community.QQGroupSetting{
		{GroupOpenID: "QA_MEMBER_GROUP_99", Label: "QA", Enabled: true, JoinURL: "https://qm.qq.com/q/TestOnly"},
	}); err != nil {
		t.Fatal(err)
	}
	dist := t.TempDir()
	serve := func(enabled []string) string {
		mux := http.NewServeMux()
		srv := httptest.NewUnstartedServer(mux)
		t.Cleanup(srv.Close)
		origin := "http://" + srv.Listener.Addr().String()
		host, err := New(f.pool, slog.New(slog.NewTextHandler(io.Discard, nil)), "test", enabled, AuthConfig{Origin: origin, TokenKey: key, QQBotGroupOpenIDs: []string{"QA_MEMBER_GROUP_99"}, MemberPreview: preview})
		if err != nil {
			t.Fatal(err)
		}
		mux.Handle("/api/", host)
		files := http.FileServer(http.Dir(dist))
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			// Mirror the edge's public root, static files and legacy SPA fallback.
			if r.URL.Path != "/" && filepath.Ext(r.URL.Path) == "" && !strings.HasPrefix(r.URL.Path, "/assets/") && !strings.HasPrefix(r.URL.Path, "/images/") {
				http.ServeFile(w, r, filepath.Join(dist, "app.html"))
				return
			}
			files.ServeHTTP(w, r)
		})
		srv.Start()
		return origin
	}
	origin := serve(strings.Fields("system identity eve access community attendance structures exchange fittings skills wallet market courier lp feedback approval sentry reminder welfare loan"))
	limited := serve(strings.Fields("system identity eve access"))
	// Transfer synthetic sessions in memory. Never place them in URLs, logs, files or command arguments.
	input, err := json.Marshal(map[string]any{"origin": origin, "limited": limited, "dist": dist, "cookie": httpapi.SessionCookie, "memberID": member.UserID,
		"actors": map[string]string{"newbie": newbieToken, "admin": adminToken, "member": memberToken, "officer": officerToken, "outside": outsideToken}})
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.CommandContext(ctx, "node", "tooling/member-browser.mjs")
	cmd.Dir = filepath.Join("..", "..", "web")
	cmd.Stdin = bytes.NewReader(input)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	cmd.Env = append(os.Environ(), "TEST_DATABASE_URL=")
	if err = cmd.Run(); err != nil {
		t.Fatal(err)
	}
}

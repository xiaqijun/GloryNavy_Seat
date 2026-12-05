package sentry

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"glorynavy.local/seat/internal/modules/sentry/internal/store"
	"glorynavy.local/seat/internal/testutil"
)

func TestSyncAccountNicknamesBackfillsInBatchesAndRefreshesNames(t *testing.T) {
	ids := make([]string, nicknameBatchSize+1)
	for i := range ids {
		ids[i] = fmt.Sprintf("account-%03d", i)
	}
	list := func(_ context.Context, after string) ([]string, error) {
		if after == "" {
			return ids[:nicknameBatchSize], nil
		}
		if after != ids[nicknameBatchSize-1] {
			return nil, fmt.Errorf("unexpected cursor %q", after)
		}
		return ids[nicknameBatchSize:], nil
	}
	names := map[string]string{ids[0]: "星海", ids[200]: "远航"}
	lookup := func(_ context.Context, batch []string) (map[string]string, error) {
		out := map[string]string{}
		for _, id := range batch {
			if n, ok := names[id]; ok {
				out[id] = n
			}
		}
		return out, nil
	}
	batches := make(chan []accountNickname, 4)
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPut || r.URL.Path != "/api/v1/integrations/seat/account-nicknames" || r.Header.Get("Authorization") != "Bearer test-token" {
			t.Errorf("unexpected nickname request method, path, or credentials")
		}
		var body struct {
			Accounts []accountNickname `json:"accounts"`
		}
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&body); err != nil {
			t.Errorf("decode nickname batch: %v", err)
		}
		batches <- body.Accounts
		fmt.Fprint(w, `{"ok":true}`)
	}))
	defer server.Close()
	remote := &HTTPRemote{BaseURL: server.URL, Client: server.Client(), Token: "test-token"}
	run := func() ([]accountNickname, []accountNickname) {
		t.Helper()
		if err := syncAccountNicknames(t.Context(), list, lookup, remote); err != nil {
			t.Fatal(err)
		}
		if len(batches) != 2 {
			t.Fatalf("sent %d batches, want 2", len(batches))
		}
		return <-batches, <-batches
	}
	first, second := run()
	if len(first) != nicknameBatchSize || first[0] != (accountNickname{ids[0], "星海"}) || first[1] != (accountNickname{ids[1], ""}) || !slices.Equal(second, []accountNickname{{ids[200], "远航"}}) {
		t.Fatal("nickname backfill lost or misattributed an account")
	}
	names[ids[0]] = "新昵称"
	delete(names, ids[200])
	first, second = run()
	if first[0].Nickname != "新昵称" || second[0] != (accountNickname{ids[200], ""}) {
		t.Fatal("changed or cleared nickname not republished")
	}
}

func TestSyncAccountNicknamesPreservesProjectionOnReadFailure(t *testing.T) {
	want := errors.New("nickname read failed")
	list := func(context.Context, string) ([]string, error) { return []string{"account"}, nil }
	lookup := func(context.Context, []string) (map[string]string, error) { return nil, want }
	server := httptest.NewTLSServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Error("unexpected write after nickname lookup failed")
	}))
	defer server.Close()
	if err := syncAccountNicknames(t.Context(), list, lookup, &HTTPRemote{BaseURL: server.URL, Client: server.Client()}); !errors.Is(err, want) {
		t.Fatalf("got %v, want lookup error", err)
	}
}

func TestIssuedNicknameAccountsIncludeHistoryAndExcludeUnissuedKeys(t *testing.T) {
	db := testutil.Database(t)
	ctx := t.Context()
	const active = "00000000-0000-4000-8000-000000000001"
	const revoked = "00000000-0000-4000-8000-000000000002"
	const unissued = "00000000-0000-4000-8000-000000000003"
	for _, account := range []string{active, revoked, unissued} {
		if _, err := db.Exec(ctx, "INSERT INTO identity_users(id) VALUES($1)", account); err != nil {
			t.Fatal(err)
		}
	}
	for i, row := range []struct{ owner, status, remote string }{
		{active, "active", "key-a"}, {active, "revoked", "key-b"}, {revoked, "revoked", "key-c"}, {unissued, "creating", ""},
	} {
		_, err := db.Exec(ctx, `INSERT INTO sentry_keys(id,account_id,operation_id,name,key_prefix,key_hash,permissions,status,remote_key_id)
			VALUES(gen_random_uuid(),$1,gen_random_uuid(),$2,'test',decode(repeat('00',32),'hex'),ARRAY['alert'],$3,$4)`,
			row.owner, fmt.Sprintf("key-%d", i), row.status, row.remote)
		if err != nil {
			t.Fatal(err)
		}
	}
	first, err := store.ListIssuedKeyAccounts(ctx, db, "", 1)
	if err != nil || !slices.Equal(first, []string{active}) {
		t.Fatalf("first page %v: %v", first, err)
	}
	last, err := store.ListIssuedKeyAccounts(ctx, db, active, nicknameBatchSize)
	if err != nil || !slices.Equal(last, []string{revoked}) {
		t.Fatalf("last page %v: %v", last, err)
	}
}

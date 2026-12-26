package eve

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/testutil"
)

func TestPersonalContractSyncOwnership(t *testing.T) {
	// No database access is permitted for a rejected or unrelated owner.
	h := &ContractHTTP{}
	for _, owner := range []ContractOwner{{}, {Kind: "character", ID: 102}, {Kind: "corporation", ID: 101}} {
		h.LookupOwner = func(context.Context, string, string, int64) (ContractOwner, error) {
			if owner.ID == 0 {
				return owner, pgx.ErrNoRows
			}
			return owner, nil
		}
		if got, err := h.PersonalContractSync(context.Background(), "member", 101, time.Time{}); !errors.Is(err, pgx.ErrNoRows) || got != "" {
			t.Fatalf("unrelated owner received %q, %v", got, err)
		}
	}
}

func TestPersonalContractSyncHealth(t *testing.T) {
	ctx := context.Background()
	db := testutil.Database(t)
	h := &ContractHTTP{pool: db, LookupOwner: func(_ context.Context, account, kind string, id int64) (ContractOwner, error) {
		if account != "member" || kind != "character" || id != 101 {
			t.Fatal("unexpected lookup")
		}
		return ContractOwner{Kind: kind, ID: id}, nil
	}}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	check := func(want ContractSyncHealth) {
		t.Helper()
		got, err := h.PersonalContractSync(ctx, "member", 101, time.Now().Add(-30*time.Minute))
		if err != nil || got != want {
			t.Fatalf("got %q, %v, want %q", got, err, want)
		}
	}
	check(ContractSyncPending)
	exec(`INSERT INTO eve_credentials(character_id,owner_hash,sealed,state,scopes)
		VALUES (101,$1,'x','ready',ARRAY[$2]::text[])`, make([]byte, 32), characterContractsScope)
	exec(`INSERT INTO eve_sync_targets(character_id,resource,generation,state,last_success_at)
		VALUES (101,'corporation_contracts',1,'idle',now())`)
	check(ContractSyncPending)
	exec(`INSERT INTO eve_sync_targets(character_id,resource,generation,state)
		VALUES (101,'character_contracts',1,'idle')`)
	check(ContractSyncPending)
	target := func(change string) {
		t.Helper()
		exec("UPDATE eve_sync_targets SET " + change + " WHERE resource='character_contracts'")
	}
	target("last_success_at=now()-interval '45 minutes'")
	check(ContractSyncPending)
	target("last_success_at=now()-interval '5 minutes'")
	check(ContractSyncReady)
	exec(`INSERT INTO eve_contract_cursors(target_id,generation,owner_id,page,pages)
		SELECT id,1,101,2,3 FROM eve_sync_targets WHERE resource='character_contracts'`)
	check(ContractSyncPending)
	exec(`UPDATE eve_contract_cursors SET generation=0`)
	check(ContractSyncReady)
	target("state='deferred',reason='rate_limited'")
	check(ContractSyncPending)
	target("reason='upstream_unavailable',failures=1")
	check(ContractSyncFailed)
	target("state='failed',failures=5")
	check(ContractSyncFailed)
	target("state='blocked',reason='invalid_response'")
	check(ContractSyncFailed)
	target("reason='access_token_rejected'")
	check(ContractSyncReauthorize)
	target("state='idle',reason='',failures=0,last_success_at=now()-interval '3 hours'")
	check(ContractSyncFailed)
	target("last_success_at=now()-interval '5 minutes'")
	exec(`UPDATE eve_credentials SET grant_generation=2,state='reauthorize'`)
	check(ContractSyncReauthorize)
	exec(`UPDATE eve_credentials SET state='ready'`)
	check(ContractSyncPending)
	target("generation=2")
	exec(`INSERT INTO eve_token_observations(character_id,generation,observed_since) VALUES(101,2,now()-interval '1 minute')`)
	check(ContractSyncPending)
	target("last_success_at=now()")
	check(ContractSyncReady)
	exec(`UPDATE eve_credentials SET scopes='{}'`)
	check(ContractSyncReauthorize)
}

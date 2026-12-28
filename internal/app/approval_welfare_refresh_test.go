package app

import (
	"context"
	"testing"

	"glorynavy.local/seat/internal/modules/exchange"
	"glorynavy.local/seat/internal/modules/welfare"
	"glorynavy.local/seat/internal/testutil"
)

// The two sources intentionally use the same numeric ID. A post-commit
// notification may run after the original HTTP client has disconnected.
func TestWelfareApprovalHostRefresh(t *testing.T) {
	ctx := t.Context()
	db := testutil.Database(t)
	w, e := &welfare.Service{Pool: db}, &exchange.Service{Pool: db}
	h, p, err := approvalHandler(db, false, nil, []string{"approval", "welfare", "exchange"}, nil, w, e, nil)
	if err != nil {
		t.Fatal(err)
	}
	if w.AfterCaseChange == nil || w.AfterSettlementChange == nil {
		t.Fatal("missing welfare approval hooks")
	}
	closed, cancel := context.WithCancel(ctx)
	cancel()
	exec := func(query string) {
		t.Helper()
		if _, err := db.Exec(ctx, query); err != nil {
			t.Fatal(err)
		}
	}
	check := func(condition string, want int) {
		t.Helper()
		var count int
		if err := db.QueryRow(ctx, "SELECT count(*) FROM approval_items WHERE "+condition).Scan(&count); err != nil || count != want {
			t.Fatalf("%s count=%d want=%d err=%v", condition, count, want, err)
		}
	}
	exec(`INSERT INTO welfare_cases(account_id,corporation_id,kind,state,detail)
		VALUES('62100000-0000-4000-8000-000000000001',10,'solo','submitted','{}');
		INSERT INTO exchange_rewards(type_id,quantity,isk_value,stock) VALUES(34,1,1,1);
		INSERT INTO exchange_redemptions(account_id,request_key,fingerprint,reward_id,type_id,quantity,recipient_id,recipient_name,isk_per_coin,isk_value,coins_minor,state,reward_name)
		SELECT '62100000-0000-4000-8000-000000000001',gen_random_uuid(),'test',id,34,1,101,'Pilot',1,1,100,'pending','Item' FROM exchange_rewards;
		INSERT INTO exchange_deliveries(order_id) VALUES(1)`)
	w.AfterCaseChange(closed, 1)
	check("source='welfare' AND bucket='pending'", 1)
	exec(`UPDATE welfare_cases SET state='approved',version=version+1`)
	w.AfterCaseChange(closed, 1)
	check("source='welfare' AND bucket='fulfillment'", 1)
	if err := p.Reconcile(ctx, h.Service.Sources); err != nil {
		t.Fatal(err)
	}
	batch := []welfare.SettlementInputItem{{Source: "welfare", ID: 1}, {Source: "exchange", ID: 1}}
	check("bucket='fulfillment'", 2)
	exec(`UPDATE exchange_deliveries SET started_at=now() WHERE order_id=1`)
	w.AfterSettlementChange(closed, batch[1:])
	matches := func() {
		t.Helper()
		current, err := e.ApprovalOrderSnapshot(ctx, 1)
		if err != nil {
			t.Fatal(err)
		}
		var equal bool
		err = db.QueryRow(ctx, `SELECT source_version=$1 AND payload=$2::jsonb FROM approval_items WHERE source='exchange' AND source_id=1`, current.Version, current.Payload).Scan(&equal)
		if err != nil || !equal {
			t.Fatalf("incorrect indexed delivery, equal=%v err=%v", equal, err)
		}
	}
	matches()
	exec(`UPDATE welfare_cases SET state='completed',version=version+1;
		UPDATE exchange_redemptions SET state='fulfilled',version=version+1,decided_at=now();
		UPDATE exchange_deliveries SET status='fulfilled'`)
	// Reading a missing order must not publish the first half of the batch.
	w.AfterSettlementChange(ctx, []welfare.SettlementInputItem{batch[0], {Source: "exchange", ID: 999}})
	check("bucket='fulfillment'", 2)
	w.AfterSettlementChange(closed, batch)
	check("bucket='history' AND source_id=1", 2)
	matches()
	// A delayed periodic reconciliation must agree with both callbacks.
	if err := p.Reconcile(ctx, h.Service.Sources); err != nil {
		t.Fatal(err)
	}
	check("bucket='history' AND source_id=1", 2)
	matches()
}

func TestWelfareApprovalRefreshRespectsEnabledSources(t *testing.T) {
	db := testutil.Database(t)
	w := &welfare.Service{Pool: db}
	if _, _, err := approvalHandler(db, false, nil, []string{"welfare"}, nil, w, nil, nil); err != nil {
		t.Fatal(err)
	}
	if w.AfterCaseChange != nil || w.AfterSettlementChange != nil {
		t.Fatal("approval disabled but hooks installed")
	}
	if _, _, err := approvalHandler(db, false, nil, []string{"approval", "welfare"}, nil, w, &exchange.Service{}, nil); err != nil {
		t.Fatal(err)
	}
	// Exchange has no pool and must not be consulted.
	w.AfterSettlementChange(t.Context(), []welfare.SettlementInputItem{{Source: "exchange", ID: 1}})
}

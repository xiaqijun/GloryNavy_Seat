package app

import (
	"testing"
	"time"

	"glorynavy.local/seat/internal/modules/exchange"
	"glorynavy.local/seat/internal/modules/reminder"
	"glorynavy.local/seat/internal/modules/welfare"
	"glorynavy.local/seat/internal/testutil"
)

// Both entries were requested for an alt. The same verified game contract
// delivered them to a different character, even if the main changes again.
func TestResultReminderUsesDeliveredCharacter(t *testing.T) {
	ctx := t.Context()
	db := testutil.Database(t)
	const owner = "62100000-0000-4000-8000-000000000001"
	const other = "62100000-0000-4000-8000-000000000002"
	run := func(stmt string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, stmt, args...); err != nil {
			t.Fatal(err)
		}
	}
	run(`INSERT INTO welfare_cases(account_id,corporation_id,kind,state,detail) VALUES
		($1,10,'solo','completed','{"character_id":"101","character_name":"Requested Alt","delivery":{"contract":{"id":"856","assignee_id":"202","acceptor_id":"202","status":"finished"}}}')`, owner)
	run(`INSERT INTO exchange_rewards(type_id,quantity,isk_value,stock) VALUES(34,1,1,1)`)
	run(`INSERT INTO exchange_redemptions(account_id,request_key,fingerprint,reward_id,type_id,quantity,recipient_id,recipient_name,isk_per_coin,isk_value,coins_minor,state,decided_at,reward_name,note)
		SELECT $1,gen_random_uuid(),'test',id,34,1,101,'Requested Alt',1,1,100,'fulfilled',now(),'Item','' FROM exchange_rewards`, owner)
	run(`INSERT INTO exchange_deliveries(order_id,status,evidence)
		SELECT id,'fulfilled','[{"id":"856","assignee_id":"202","acceptor_id":"202","status":"finished"}]' FROM exchange_redemptions`)
	s := &reminder.Service{}
	mods := []string{"welfare", "exchange"}
	registerReminderSources(s, mods, "welfare", &welfare.Service{Pool: db}, "welfare_result")
	registerReminderSources(s, mods, "exchange", &exchange.Service{Pool: db}, "exchange_result")
	since := time.Now().Add(-time.Hour)
	verify := func(kind string, expected int64) {
		t.Helper()
		details := s.Details[kind]
		if foreign, err := details(ctx, other, since); err != nil || len(foreign) != 0 {
			t.Fatalf("%s other owner %d, %v", kind, len(foreign), err)
		}
		keys, err := s.Sources[kind](ctx, owner, since)
		if err != nil || len(keys) != 1 {
			t.Fatalf("%s keys %v, %v", kind, keys, err)
		}
		items, err := details(ctx, owner, since)
		if err != nil || len(items) != 1 || items[0].Key != keys[0] {
			t.Fatalf("%s details %d, %v", kind, len(items), err)
		}
		var id int64
		for _, f := range items[0].Fields {
			if f.Label == "领取角色" {
				if f.Value != "" {
					t.Errorf("%s used request snapshot %q", kind, f.Value)
				}
				id = f.CharacterID
			}
		}
		if id != expected {
			t.Errorf("%s recipient %d, want %d", kind, id, expected)
		}
	}
	verify("welfare_result", 202)
	verify("exchange_result", 202)
	run(`UPDATE welfare_cases SET detail=jsonb_set(detail,'{delivery,contract,acceptor_id}','"303"')`)
	run(`UPDATE exchange_deliveries SET evidence=evidence || evidence`)
	verify("welfare_result", 0)
	verify("exchange_result", 0)
}

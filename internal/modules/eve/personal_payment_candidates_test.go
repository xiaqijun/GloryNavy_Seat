package eve

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/testutil"
)

func TestPersonalPaymentCandidatesAccess(t *testing.T) {
	h := &ContractHTTP{}
	ctx := context.Background()
	since := time.Now()
	rejected := func(account string, recipient int64, from time.Time, amounts []int64) {
		t.Helper()
		got, more, err := h.PersonalPaymentCandidates(ctx, account, recipient, from, amounts)
		if !errors.Is(err, pgx.ErrNoRows) || len(got) != 0 || more {
			t.Fatalf("unexpected result: %d, %v, %v", len(got), more, err)
		}
	}
	rejected("member", 123, since, []int64{0})
	h.LookupOwner = func(context.Context, string, string, int64) (ContractOwner, error) {
		t.Fatal("invalid query reached ownership check")
		return ContractOwner{}, nil
	}
	rejected("", 123, since, []int64{0})
	rejected("member", 0, since, []int64{0})
	rejected("member", 123, time.Time{}, []int64{0})
	rejected("member", 123, since, nil)
	rejected("member", 123, since, []int64{100, -1})
	rejected("member", 123, since, make([]int64, 102))
	for _, owner := range []ContractOwner{{}, {Kind: "corporation", ID: 123}, {Kind: "character", ID: 456}} {
		h.LookupOwner = func(context.Context, string, string, int64) (ContractOwner, error) {
			if owner.ID == 0 {
				return owner, pgx.ErrNoRows
			}
			return owner, nil
		}
		rejected("member", 123, since, []int64{0})
	}
}

func TestPersonalPaymentCandidates(t *testing.T) {
	ctx := context.Background()
	db := testutil.Database(t)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	since := time.Date(2026, 10, 1, 8, 0, 0, 0, time.UTC)
	h := &ContractHTTP{pool: db, LookupOwner: func(_ context.Context, account, kind string, id int64) (ContractOwner, error) {
		if account != "member" || kind != "character" || id != 123 {
			t.Fatal("unexpected ownership check")
		}
		return ContractOwner{Kind: kind, ID: id}, nil
	}}
	exec(`INSERT INTO eve_contracts(owner_kind,owner_id,contract_id,source_character_id,source_generation,contract_type,status,payload)
		SELECT 'character',123,id,123,1,typ,status,
		'{"issuer_id":456,"assignee_id":123,"price":0,"reward":105315450,"date_issued":"2026-10-01T08:00:00Z"}'::jsonb || extra::jsonb
		FROM (VALUES
		(1,'item_exchange','outstanding','{}'),
		(2,'item_exchange','finished','{"acceptor_id":123,"reward":105315450.66,"title":"BATCH-typo"}'),
		(3,'item_exchange','outstanding','{"reward":105315451}'),
		(4,'item_exchange','outstanding','{"reward":21833751}'),
		(5,'item_exchange','outstanding','{"reward":0}'),
		(6,'item_exchange','outstanding','{"reward":90071992547409.93}'),
		(7,'item_exchange','outstanding','{"reward":90071992547409.94}'),
		(8,'item_exchange','outstanding','{"reward":105315450.65}'),
		(9,'item_exchange','outstanding','{"reward":0,"price":105315450}'),
		(10,'item_exchange','finished','{}'),
		(11,'item_exchange','finished','{"acceptor_id":789}'),
		(12,'item_exchange','outstanding','{"assignee_id":789}'),
		(13,'item_exchange','outstanding','{"issuer_id":123}'),
		(14,'item_exchange','outstanding','{"price":1}'),
		(15,'item_exchange','outstanding','{"date_issued":"2026-10-01T07:59:59Z"}'),
		(16,'courier','outstanding','{}'),
		(17,'item_exchange','cancelled','{}'),
		(18,'item_exchange','deleted','{}'),
		(19,'item_exchange','failed','{}'),
		(20,'item_exchange','rejected','{}'),
		(21,'item_exchange','reversed','{}'),
		(22,'item_exchange','outstanding','{}'),
		(23,'item_exchange','outstanding','{"acceptor_id":789}')) AS v(id,typ,status,extra)`)
	exec(`INSERT INTO eve_delivery_claims(contract_id,module,reference_id) VALUES (22,'exchange',99)`)
	exec(`INSERT INTO eve_contracts(owner_kind,owner_id,contract_id,source_character_id,source_generation,contract_type,status,payload)
		SELECT owner_kind,987,24,987,1,contract_type,status,payload FROM eve_contracts WHERE contract_id=1
		UNION ALL
		SELECT 'corporation',123,25,123,1,contract_type,status,payload FROM eve_contracts WHERE contract_id=1`)
	exec(`INSERT INTO eve_credentials(character_id,owner_hash,sealed,state,scopes)
		VALUES (123,$1,'x','ready',ARRAY[$2]::text[])`, make([]byte, 32), characterContractsScope)
	exec(`INSERT INTO eve_sync_targets(character_id,resource,generation,state) VALUES (123,'character_contracts',1,'idle')`)
	exec(`INSERT INTO eve_contract_details(owner_kind,owner_id,contract_id,part,target_id,source_character_id,generation,state)
		SELECT 'character',123,5,'items',id,123,1,'ready' FROM eve_sync_targets WHERE character_id=123`)
	exec(`INSERT INTO eve_contract_items(owner_kind,owner_id,contract_id,record_id,type_id,quantity,is_included,is_singleton)
		VALUES ('character',123,5,1,17715,9007199254740993,true,true)`)
	// Irrelevant contracts are filtered before limiting.
	exec(`INSERT INTO eve_contracts(owner_kind,owner_id,contract_id,source_character_id,source_generation,contract_type,status,payload)
		SELECT 'character',123,n,123,1,contract_type,status,payload || '{"reward":42}'::jsonb FROM eve_contracts
		CROSS JOIN generate_series(1000,1150) AS n WHERE contract_id=1`)
	got, more, err := h.PersonalPaymentCandidates(ctx, "member", 123, since, []int64{10531545066, 2183375100, 10531545066, 9007199254740993})
	if err != nil || more || len(got) != 5 || got[0].ID != 6 || got[1].ID != 4 || got[2].ID != 3 || got[3].ID != 2 || got[4].ID != 1 {
		t.Fatalf("unexpected candidates: %+v, %v, %v", got, more, err)
	}
	if got[0].Reward != "90071992547409.93" || got[3].Title != "BATCH-typo" || got[4].Title != "" || got[4].ItemsReady || got[4].Payload != nil || got[4].ContentToken != "" {
		t.Fatalf("incorrect hint projection: %+v", got)
	}
	got, more, err = h.PersonalPaymentCandidates(ctx, "member", 123, since, []int64{0})
	if err != nil || more || len(got) != 1 || got[0].ID != 5 || !got[0].ItemsReady || len(got[0].Items) != 1 || got[0].Items[0].Quantity != 9007199254740993 {
		t.Fatalf("item hint: %+v, %v, %v", got, more, err)
	}
	got, more, err = h.PersonalPaymentCandidates(ctx, "member", 123, since, []int64{4200})
	if err != nil || !more || len(got) != 100 || got[0].ID != 1150 || got[99].ID != 1051 {
		t.Fatalf("bounded result: %d, %v, %v", len(got), more, err)
	}
	var claims int
	if err := db.QueryRow(ctx, "SELECT count(*) FROM eve_delivery_claims").Scan(&claims); err != nil || claims != 1 {
		t.Fatalf("claim count after read: %d, %v", claims, err)
	}
}

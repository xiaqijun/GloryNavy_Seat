package eve

import (
	"context"
	"testing"
	"time"

	"glorynavy.local/seat/internal/modules/eve/internal/store"
	"glorynavy.local/seat/internal/testutil"
)

func TestLoanCashCandidateCompleteness(t *testing.T) {
	ctx := t.Context()
	pool := testutil.Database(t)
	h := &ContractHTTP{pool: pool, Owners: func(context.Context, string) ([]ContractOwner, error) {
		return []ContractOwner{{Kind: "character", ID: 101}, {Kind: "character", ID: 202}}, nil
	}}
	since := time.Now().Add(-time.Hour)
	put := func(db store.DBTX, owner, id int64, title string) {
		t.Helper()
		_, err := store.New(db).UpsertContract(ctx, store.UpsertContractParams{
			OwnerKind: "character", OwnerID: owner, ContractID: id, ContractType: "item_exchange", Status: "finished",
			Payload: []byte(`{"issuer_id":101,"assignee_id":202,"title":"` + title + `","reward":100,"price":0}`),
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	const title = "GNV-LOAN-DEPOSIT-5"
	put(pool, 101, 1, title)
	put(pool, 202, 1, title)
	rows, err := h.LoanCashContracts(ctx, "actor", since)
	if err != nil || len(rows) != 1 || rows[0].Title != title {
		t.Fatalf("same contract visible twice: %d, %v", len(rows), err)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	put(tx, 101, 2, title)
	if rows, err := h.LoanCashContractsTx(ctx, tx, "actor", since); err != nil || len(rows) != 2 {
		t.Fatalf("transaction missing new candidate: %d, %v", len(rows), err)
	}
	put(tx, 202, 2, "GNV-LOAN-DEPOSIT-6")
	if rows, err := h.LoanCashContractsTx(ctx, tx, "actor", since); err == nil || len(rows) != 0 {
		t.Fatal("conflicting owner snapshots were accepted")
	}
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	for id := int64(2); id <= store.LoanCashCandidateLimit; id++ {
		put(pool, 101, id, title)
	}
	if rows, err := h.LoanCashContracts(ctx, "actor", since); err != nil || len(rows) != store.LoanCashCandidateLimit {
		t.Fatalf("full candidate page: %d, %v", len(rows), err)
	}
	put(pool, 101, store.LoanCashCandidateLimit+1, title)
	if rows, err := h.LoanCashContracts(ctx, "actor", since); err == nil || len(rows) != 0 {
		t.Fatal("truncated candidate list appeared complete")
	}
	// Non-cash exchanges must not exhaust the bound. Retain one explicitly
	// labelled but invalid payment so a blank memo cannot mask it.
	if _, err := pool.Exec(ctx, `UPDATE eve_contracts SET payload=payload-'title'
		WHERE owner_id=101 AND contract_id>2`); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO eve_contract_items
		(owner_kind,owner_id,contract_id,record_id,type_id,quantity,is_included,is_singleton)
		SELECT owner_kind,owner_id,contract_id,contract_id,34,1,true,false FROM eve_contracts
		WHERE owner_id=101 AND contract_id>1`); err != nil {
		t.Fatal(err)
	}
	rows, err = h.LoanCashContracts(ctx, "actor", since)
	if err != nil || len(rows) != 2 || rows[0].ID != 2 || len(rows[0].Items) != 1 || rows[1].ID != 1 {
		t.Fatalf("cash candidate filtering: %d, %v", len(rows), err)
	}
}

package eve

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"glorynavy.local/seat/internal/modules/eve/internal/store"
	"glorynavy.local/seat/internal/testutil"
	"glorynavy.local/seat/migrations"
)

func TestLoanDeliveryClaimsUpgradeAndRollback(t *testing.T) {
	ctx := t.Context()
	pool := testutil.Database(t)
	db := stdlib.OpenDBFromPool(pool)
	defer db.Close()
	p, err := goose.NewProvider(goose.DialectPostgres, db, migrations.Files)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = p.DownTo(ctx, 120); err != nil {
		t.Fatal(err)
	}
	const claim = "INSERT INTO eve_delivery_claims(contract_id,module,reference_id) VALUES ($1,$2,5)"
	if _, err = pool.Exec(ctx, claim, 10, "welfare"); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, claim, 11, "loan"); err == nil {
		t.Fatal("expected the pre-121 module constraint")
	}
	if _, err = p.UpTo(ctx, 121); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, claim, 15, "other"); err == nil {
		t.Fatal("an unknown claim module was accepted")
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	for _, module := range []string{"loan", "loan_deposit", "exchange"} {
		if err := ClaimDeliveryTx(ctx, tx, 10, module, 5); !errors.Is(err, ErrDeliveryClaimed) {
			t.Fatalf("lost prior claim for %s: %v", module, err)
		}
	}
	for i, module := range []string{"loan", "loan_deposit"} {
		id := int64(11 + i)
		for range 2 {
			if err := ClaimDeliveryTx(ctx, tx, id, module, 5); err != nil {
				t.Fatal(err)
			}
		}
		if err := ClaimDeliveryTx(ctx, tx, id, module, 6); !errors.Is(err, ErrDeliveryClaimed) {
			t.Fatalf("reuse on another loan: %v", err)
		}
		if err := ClaimDeliveryTx(ctx, tx, id, "exchange", 5); !errors.Is(err, ErrDeliveryClaimed) {
			t.Fatalf("cross-module reuse: %v", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := p.DownTo(ctx, 120); err == nil || !strings.Contains(err.Error(), "Loan contract claims exist") {
		t.Fatalf("expected rollback guard, got %v", err)
	}
	var n int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM eve_delivery_claims").Scan(&n); err != nil || n != 3 {
		t.Fatalf("claims after rollback attempt: %d, %v", n, err)
	}
}

func TestLoanCashCandidatesExcludeClaimedContractsBeforeLimit(t *testing.T) {
	pool := testutil.Database(t)
	ctx := t.Context()
	q := store.New(pool)
	for id := int64(1); id <= 101; id++ {
		_, err := q.UpsertContract(ctx, store.UpsertContractParams{
			OwnerKind: "character", OwnerID: 123, ContractID: id,
			ContractType: "item_exchange", Status: "finished", Payload: []byte(`{"assignee_id":123,"issuer_id":456,"price":0,"reward":100}`),
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	if _, err := pool.Exec(ctx, `INSERT INTO eve_delivery_claims(contract_id,module,reference_id)
		SELECT i,'exchange',i FROM generate_series(2,101) i`); err != nil {
		t.Fatal(err)
	}
	rows, err := store.LoanCashContracts(ctx, pool, "character", 123, time.Now().Add(-time.Hour))
	if err != nil || len(rows) != 1 {
		t.Fatalf("unclaimed candidate count=%d, err=%v", len(rows), err)
	}
	var c struct {
		ID int64 `json:"id,string"`
	}
	if err := json.Unmarshal(rows[0], &c); err != nil || c.ID != 1 {
		t.Fatalf("oldest unclaimed candidate: %d, %v", c.ID, err)
	}
}

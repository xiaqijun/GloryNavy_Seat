package loan

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func TestCollateralContractConsumedOnceAcrossRequestAndLegacyOwner(t *testing.T) {
	f := newAutoSecurityFixture(t)
	const half = int64(100_000_000_000)
	f.input.AllocationMinor = half
	f.input.Items = []AssetSelection{{ItemID: 501, Quantity: 1}}
	req, err := f.s.CreateCollateralRequest(f.ctx, f.borrower, f.c.ID, f.input)
	if err != nil || req.CoverageMinor != half {
		t.Fatalf("partial request: %+v %v", req, err)
	}

	// Both participants have a cached copy, as visible to a site administrator.
	contract := Contract{ID: 941, OwnerKind: "character", OwnerID: 111, Type: "item_exchange", Status: "finished",
		ItemsReady: true, Items: []byte(`[{"type_id":34,"quantity":1,"included":true}]`), Price: "0", Reward: "0",
		IssuerID: 111, AcceptorID: 333, Completed: time.Now().UTC().Format(time.RFC3339)}
	f.s.Contracts = ContractAdapter{ClaimFunc: eve.ClaimDeliveryTx,
		ReadFunc: func(context.Context, string, string, int64, int64) (Contract, error) { return contract, nil }}
	f.s.ReadContractTx = func(context.Context, pgx.Tx, string, string, int64, int64) (Contract, error) { return contract, nil }
	in := CollateralInput{RequestID: req.ID, OwnerAccountID: f.borrower, ContractKind: "character", ContractOwnerID: 111, ContractID: contract.ID}
	register := func() (store.Collateral, error) {
		return f.s.AddCollateral(f.ctx, f.borrower, f.c.ID, in)
	}
	approve := func(col store.Collateral) {
		t.Helper()
		if _, err := f.s.DecideCollateral(f.ctx, f.manager, col.ID, DecisionInput{Version: col.Version, State: "approved"}); err != nil {
			t.Fatal(err)
		}
	}
	first, err := register()
	if err != nil {
		t.Fatal(err)
	}
	approve(first)
	in.RequestID = 0
	contract.OwnerID, in.ContractOwnerID = 333, 333
	if second, err := register(); !errors.Is(err, ErrConflict) {
		if err == nil {
			approve(second)
		}
		coverage, _ := store.Coverage(f.ctx, f.db, f.c.ID)
		t.Fatalf("same collateral contract via second cache: coverage %d, want %d, err=%v", coverage, half, err)
	}
	security, err := f.s.caseSecurity(f.ctx, f.db, f.c, 0)
	if err != nil || security.EffectiveMinor != half || security.PendingMinor != 0 || security.UnallocatedMinor != half {
		t.Fatalf("duplicate changed allocation: %+v %v", security, err)
	}
	contract.ID++
	in.ContractID = contract.ID
	other, err := register()
	if err != nil {
		t.Fatal(err)
	}
	approve(other)
	if got, err := store.Coverage(f.ctx, f.db, f.c.ID); err != nil || got != 2*half {
		t.Fatalf("distinct legacy contract: coverage %d, err=%v", got, err)
	}
}

func TestCollateralChecksLockedOwnerAndFrozenRecipient(t *testing.T) {
	f := newAutoSecurityFixture(t)
	setTestOfficers(f.s, Character{ID: 333, AccountID: f.manager, IsMain: true}, Character{ID: 334, AccountID: f.manager})
	request, err := f.s.CreateCollateralRequest(f.ctx, f.borrower, f.c.ID, f.input)
	if err != nil {
		t.Fatal(err)
	}
	contract := Contract{ID: 911, OwnerKind: "character", OwnerID: 111, Type: "item_exchange", Status: "finished", ItemsReady: true,
		Items: []byte(`[{"type_id":34,"quantity":2,"included":true}]`), Price: "0", Reward: "0",
		IssuerID: 111, AcceptorID: 333, Completed: time.Now().UTC().Format(time.RFC3339)}
	fresh := contract
	f.s.Contracts = ContractAdapter{ClaimFunc: eve.ClaimDeliveryTx,
		ReadFunc: func(context.Context, string, string, int64, int64) (Contract, error) { return contract, nil }}
	f.s.ReadContractTx = func(context.Context, pgx.Tx, string, string, int64, int64) (Contract, error) { return fresh, nil }
	in := CollateralInput{RequestID: request.ID, OwnerAccountID: f.borrower, ContractKind: contract.OwnerKind, ContractOwnerID: 111, ContractID: contract.ID}
	for _, change := range []func(*Contract){
		func(c *Contract) { c.ID++ }, func(c *Contract) { c.OwnerID++ }, func(c *Contract) { c.Type = "courier" },
	} {
		fresh = contract
		change(&fresh)
		if _, err := f.s.AddCollateral(f.ctx, f.borrower, f.c.ID, in); !errors.Is(err, ErrContract) {
			t.Fatalf("contract changed before delivery: %v", err)
		}
	}
	fresh = contract
	col, err := f.s.AddCollateral(f.ctx, f.borrower, f.c.ID, in)
	if err != nil {
		t.Fatal(err)
	}
	approve := DecisionInput{Version: col.Version, State: "approved"}
	fresh.Status = "deleted"
	if _, err = f.s.DecideCollateral(f.ctx, f.manager, col.ID, approve); !errors.Is(err, ErrContract) {
		t.Fatalf("status changed in transaction: %v", err)
	}
	contract.AcceptorID = 334
	fresh = contract
	if _, err = f.s.DecideCollateral(f.ctx, f.manager, col.ID, approve); !errors.Is(err, ErrContract) {
		t.Fatalf("different eligible officer received frozen collateral: %v", err)
	}
	if total, err := store.Coverage(f.ctx, f.db, f.c.ID); err != nil || total != 0 {
		t.Fatalf("rejected evidence counted as collateral: %d %v", total, err)
	}
	contract.AcceptorID = 333
	fresh = contract
	if _, err = f.s.DecideCollateral(f.ctx, f.manager, col.ID, approve); err != nil {
		t.Fatal(err)
	}
	if total, err := store.Coverage(f.ctx, f.db, f.c.ID); err != nil || total != request.CoverageMinor {
		t.Fatalf("verified coverage: %d %v", total, err)
	}
}

package welfare

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

// Change the cache or character bindings between the initial scan and the
// transaction. No stale observation can consume a contract or finish a case.
func TestSettlementCommitRechecksEvidence(t *testing.T) {
	ctx := t.Context()
	s, coins := fixture(t)
	s.MainCharacterID = func(context.Context, string) (int64, error) { return 123, nil }
	s.ClaimDelivery = eve.ClaimDeliveryTx
	s.SettlementCompleteTx = s.CompleteMergedDeliveryTx
	s.ExchangeSettlementCompleteTx = coins.CompleteMergedDeliveryTx
	input := SettlementInput{RequestKey: key(19890)}
	for _, amount := range []int64{10000, 20000} {
		row, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo",
			State: "approved", Award: amount, Detail: raw(Detail{CharacterID: 123}), Keys: []string{}})
		if err != nil {
			t.Fatal(err)
		}
		input.Items = append(input.Items, SettlementInputItem{Source: "welfare", ID: row.ID})
	}
	v, err := s.CreateSettlementBatch(ctx, adminID, input)
	if err != nil {
		t.Fatal(err)
	}
	b := v.Batch
	contract := eve.DeliveryContract{ID: 9012, Type: "item_exchange", Title: b.SettlementReference, Status: "finished",
		IssuerID: 456, AssigneeID: 123, AcceptorID: 123, Price: "0", Reward: "300", ItemsReady: true,
		Issued: b.CreatedAt, Completed: b.CreatedAt.Add(time.Second).Format(time.RFC3339Nano), ContentToken: "original"}
	owners := map[int64]string{123: userID, 456: adminID}
	lockedOwners := owners
	s.PaymentBindings = func(_ context.Context, tx pgx.Tx, _ []int64) (map[int64]string, error) {
		if tx != nil {
			return lockedOwners, nil
		}
		return owners, nil
	}
	scan := []eve.DeliveryContract{contract}
	locked := scan
	s.PaymentContracts = func(_ context.Context, tx pgx.Tx, account string, id int64, ref string, _ time.Time) ([]eve.DeliveryContract, error) {
		if testSingleLossLookup(ref) && account == userID && id == 123 {
			return nil, nil
		}
		if account != userID || id != 123 || ref != contract.Title {
			t.Fatal("incorrect contract scope")
		}
		if tx != nil {
			return locked, nil
		}
		return scan, nil
	}
	process := func() error {
		t.Helper()
		if _, err := s.Pool.Exec(ctx, `UPDATE welfare_contract_settlement_batches SET next_run_at=now() WHERE id=$1`, b.ID); err != nil {
			t.Fatal(err)
		}
		return s.ProcessSettlementBatch(ctx, b.ID)
	}
	assertUnpaid := func() {
		t.Helper()
		got, err := store.SettlementBatchByID(ctx, s.Pool, b.ID)
		if err != nil || got.CompletedCount != 0 || got.ContractID != nil {
			t.Fatal(got, err)
		}
		var claims int
		if err := s.Pool.QueryRow(ctx, `SELECT count(*) FROM eve_delivery_claims WHERE contract_id=$1`, contract.ID).Scan(&claims); err != nil || claims != 0 {
			t.Fatal("premature claim", claims, err)
		}
		for _, item := range input.Items {
			row, err := store.Read(ctx, s.Pool, item.ID)
			if err != nil || row.State != "approved" {
				t.Fatal("premature completion", row, err)
			}
		}
	}

	// Ten retired contracts followed by a live one may hide another live
	// contract outside the bounded query. A shorter scan can still settle.
	var capped []eve.DeliveryContract
	for i := range 10 {
		dead := contract
		dead.ID, dead.Status = int64(9000+i), "cancelled"
		capped = append(capped, dead)
	}
	scan = append(capped, contract)
	if err := process(); err != nil {
		t.Fatal(err)
	}
	assertUnpaid()
	s.PaymentSync = func(context.Context, string, int64, time.Time) (eve.ContractSyncHealth, error) {
		return eve.ContractSyncReady, nil
	}
	s.PaymentCandidates = func(context.Context, string, int64, time.Time, []int64) ([]eve.DeliveryContract, bool, error) {
		return nil, false, nil
	}
	scan[len(scan)-1].Status = "cancelled"
	view, err := s.SettlementBatch(ctx, adminID, b.ID)
	if err != nil || view.Batch.DeliveryStatus != "multiple_contracts" || view.DuplicateCheck == nil ||
		view.DuplicateCheck.State != "incomplete" || !view.DuplicateCheck.Truncated {
		t.Fatal("truncated scan cleared duplicate warning", view, err)
	}
	scan = []eve.DeliveryContract{contract}
	changed, duplicate := contract, contract
	changed.ContentToken = "changed"
	duplicate.ID++
	for _, tc := range []struct {
		name     string
		bindings map[int64]string
		evidence []eve.DeliveryContract
	}{
		{"recipient rebound", map[int64]string{123: otherID, 456: adminID}, scan},
		{"issuer unbound", map[int64]string{123: userID}, scan},
		{"contract removed", owners, nil},
		{"content changed", owners, []eve.DeliveryContract{changed}},
		{"second contract", owners, []eve.DeliveryContract{contract, duplicate}},
		{"truncated recheck", owners, append(capped, contract)},
	} {
		lockedOwners, locked = tc.bindings, tc.evidence
		if err := process(); !errors.Is(err, ErrConflict) {
			t.Fatalf("%s: %v", tc.name, err)
		}
		assertUnpaid()
	}
	lockedOwners, locked = owners, scan
	if err := process(); err != nil {
		t.Fatal(err)
	}
	if err := process(); err != nil {
		t.Fatal(err)
	}
	got, err := store.SettlementBatchByID(ctx, s.Pool, b.ID)
	if err != nil || got.State != "completed" || got.CompletedCount != 2 || got.ContractID == nil || *got.ContractID != contract.ID {
		t.Fatal(got, err)
	}
}

package welfare

import (
	"context"
	"errors"
	"testing"
	"time"

	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func TestSettlementPinsOnlyVerifiedRecipient(t *testing.T) {
	contract, recipient := int64(888), int64(123)
	b := store.SettlementBatch{AccountID: userID, SettlementReference: "BATCH-20261225-000019", RecipientIDs: raw([]int64{123})}
	s := &Service{
		MainCharacterID:   func(context.Context, string) (int64, error) { return 999, nil },
		MainCharacterName: func(context.Context, string) (string, error) { return "New Main", nil },
		Characters: func(context.Context, string) ([]Character, error) {
			return []Character{{ID: 123, Name: "Original Pilot"}, {ID: 999, Name: "New Main"}}, nil
		},
	}
	check := func(id, name string) {
		t.Helper()
		got, err := s.settlementBatchForRead(t.Context(), b)
		if err != nil || string(got.RecipientIDs) != id || string(got.RecipientNames) != name {
			t.Fatalf("recipient %s %s, want %s %s: %v", got.RecipientIDs, got.RecipientNames, id, name, err)
		}
	}
	check("[999]", `["New Main"]`)
	b.ContractID, b.ContractRecipientID = &contract, &recipient
	b.DeliveryStatus = "contract_mismatch"
	check("[999]", `["New Main"]`)
	b.DeliveryStatus = store.SettlementAwaitingAcceptance
	check("[123]", `["Original Pilot"]`)
	b.DeliveryStatus, b.State = "", "completed"
	check("[123]", `["Original Pilot"]`)
	s.Characters = func(context.Context, string) ([]Character, error) { return nil, nil }
	check("[123]", "")
	b.RecipientIDs = raw([]int64{123, 999})
	check("[999]", `["New Main"]`)
}

func TestSettlementPreservesClosedBatchAndOriginalReceipt(t *testing.T) {
	ctx := t.Context()
	s, _ := fixture(t)
	c := eve.DeliveryContract{ID: 912, Status: "finished"}
	row, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "completed", Award: 500, Keys: []string{},
		Detail: raw(Detail{CharacterID: 123, Delivery: &Delivery{Contract: c}})})
	if err != nil {
		t.Fatal(err)
	}
	b, err := store.CreateSettlementBatch(ctx, s.Pool, adminID, key(809), "", userID, "BATCH-20261225-000019", 500, raw([]int{}), raw([]int64{123}), []store.SettlementSelection{{Source: "welfare", SourceID: row.ID}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Pool.Exec(ctx, `UPDATE welfare_contract_settlement_batches SET state='completed',completed_count=1,finished_at=now() WHERE id=$1`, b.ID); err != nil {
		t.Fatal(err)
	}
	if err = s.RetrySettlementBatch(ctx, adminID, b.ID); err != nil {
		t.Fatal(err)
	}
	got, err := store.SettlementBatchByID(ctx, s.Pool, b.ID)
	if err != nil || got.State != "completed" || got.Version != b.Version {
		t.Fatal("closed batch reopened", got, err)
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if err = s.CompleteMergedDeliveryTx(ctx, tx, row.ID, c, adminID); err != nil {
		t.Fatal(err)
	}
	c.ID++
	if err = s.CompleteMergedDeliveryTx(ctx, tx, row.ID, c, adminID); !errors.Is(err, ErrConflict) {
		t.Fatal("second contract accepted", err)
	}
}

func TestSettlementStaleWorkerCannotPublish(t *testing.T) {
	ctx := t.Context()
	s, _ := fixture(t)
	b, err := store.CreateSettlementBatch(ctx, s.Pool, adminID, key(810), "", userID, "BATCH-20261225-000020", 500, raw([]int{}), raw([]int64{123}), []store.SettlementSelection{{Source: "welfare", SourceID: 444}})
	if err != nil {
		t.Fatal(err)
	}
	b.Version, err = store.ClaimSettlementBatch(ctx, s.Pool, b.ID)
	if err != nil || b.Version == 0 {
		t.Fatal(b, err)
	}
	if _, err = s.Pool.Exec(ctx, `UPDATE welfare_contract_settlement_batches SET version=version+1,next_run_at=$2 WHERE id=$1`, b.ID, time.Now()); err != nil {
		t.Fatal(err)
	}
	err = s.recordSettlementProgress(ctx, b, &eve.DeliveryContract{ID: 903, AssigneeID: 123}, store.SettlementAwaitingAcceptanceError)
	if err == nil {
		t.Fatal("stale evidence accepted")
	}
	got, err := store.SettlementBatchByID(ctx, s.Pool, b.ID)
	if err != nil || got.ContractID != nil || got.Version != b.Version+1 {
		t.Fatal(got, err)
	}
}

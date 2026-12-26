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

func TestMergedContractCheck(t *testing.T) {
	s, coins := fixture(t)
	ctx := context.Background()
	s.MainCharacterID = func(context.Context, string) (int64, error) { return 123, nil }
	s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
		return map[int64]string{456: adminID}, nil
	}
	s.ClaimDelivery = eve.ClaimDeliveryTx
	s.SettlementCompleteTx = s.CompleteMergedDeliveryTx
	s.ExchangeSettlementCompleteTx = coins.CompleteMergedDeliveryTx
	var selection []SettlementInputItem
	for _, amount := range []int64{2183375100, 8348169966} {
		row, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved", Award: amount, Detail: raw(Detail{CharacterID: 123}), Keys: []string{}})
		if err != nil {
			t.Fatal(err)
		}
		selection = append(selection, SettlementInputItem{Source: "welfare", ID: row.ID})
	}
	v, err := s.CreateSettlementBatch(ctx, adminID, SettlementInput{RequestKey: key(809), Items: selection})
	if err != nil {
		t.Fatal(err)
	}
	b := v.Batch
	var health eve.ContractSyncHealth
	var healthErr, cacheErr error
	var contracts []eve.DeliveryContract
	s.PaymentSync = func(_ context.Context, account string, id int64, since time.Time) (eve.ContractSyncHealth, error) {
		if account != userID || id != 123 || !since.Equal(b.CreatedAt) {
			t.Fatalf("wrong sync target %s/%d/%s", account, id, since)
		}
		return health, healthErr
	}
	s.PaymentContracts = func(_ context.Context, _ pgx.Tx, account string, id int64, ref string, since time.Time) ([]eve.DeliveryContract, error) {
		if account != userID || id != 123 || ref != b.SettlementReference || !since.Equal(b.CreatedAt) {
			t.Fatal("wrong contract lookup")
		}
		return contracts, cacheErr
	}
	check := func(sync eve.ContractSyncHealth, status, reason string) {
		t.Helper()
		health = sync
		if _, err := s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_batches SET next_run_at=now() WHERE id=$1", b.ID); err != nil {
			t.Fatal(err)
		}
		if err := s.ProcessSettlementBatch(ctx, b.ID); !errors.Is(err, cacheErr) {
			t.Fatal(err)
		}
		view, err := s.SettlementBatch(ctx, adminID, b.ID)
		if err != nil {
			t.Fatal(err)
		}
		list, err := s.SettlementBatches(ctx, adminID)
		if err != nil || len(list) != 1 {
			t.Fatalf("list: %v %v", list, err)
		}
		for _, got := range []store.SettlementBatch{view.Batch, list[0].SettlementBatch} {
			if got.DeliveryStatus != status || got.ContractCheck != reason || got.CompletedCount != 0 || got.FailedCount != 0 || (got.ContractID == nil) != (len(contracts) == 0) {
				t.Fatalf("want %s/%s, got %+v", status, reason, got)
			}
		}
		member, err := store.MemberBatches(ctx, s.Pool, userID)
		if err != nil || len(member) != 2 {
			t.Fatalf("member links: %v %v", member, err)
		}
		for _, link := range member {
			if link.Status != status || link.ContractCheck != reason {
				t.Fatalf("member view: %+v", link)
			}
		}
		for _, item := range selection {
			row, err := store.Read(ctx, s.Pool, item.ID)
			if err != nil || row.State != "approved" {
				t.Fatal("unverified contract changed original case", err)
			}
		}
	}
	cacheErr = errors.New("initial cache read failed")
	check(eve.ContractSyncReady, "waiting_contract", "sync_error")
	cacheErr = nil
	check(eve.ContractSyncPending, "waiting_contract", "sync_pending")
	check(eve.ContractSyncReauthorize, "waiting_contract", "reauthorize")
	check(eve.ContractSyncFailed, "waiting_contract", "sync_error")
	check(eve.ContractSyncReady, "waiting_contract", "not_found")
	cacheErr = errors.New("cache unavailable")
	check(eve.ContractSyncReady, "waiting_contract", "sync_error")
	cacheErr = nil
	healthErr = errors.New("metadata read failed")
	check("", "waiting_contract", "sync_error")
	healthErr = nil
	contracts = []eve.DeliveryContract{{ID: 900, Type: "item_exchange", Title: b.SettlementReference, IssuerID: 456, AssigneeID: 123, Price: "0", Reward: "105315450", ItemsReady: true, Status: "outstanding", Issued: b.CreatedAt, ContentToken: "fixed"}}
	check(eve.ContractSyncReauthorize, "awaiting_acceptance", "")
	cacheErr = errors.New("cache unavailable")
	check(eve.ContractSyncFailed, "awaiting_acceptance", "")
}

func TestMergedContractCheckRequiresUnanimousEvidence(t *testing.T) {
	for _, tc := range []struct {
		a, b, status string
	}{
		{store.SettlementWaitingContractError, store.SettlementWaitingContractError, "waiting_contract"},
		{store.SettlementNotFound, store.SettlementWaitingContractError, ""},
		{store.SettlementReauthorize, store.SettlementSyncError, ""},
		{store.SettlementNotFound, store.SettlementAwaitingAcceptanceError, ""},
	} {
		items := []store.SettlementItem{{LastError: tc.a}, {LastError: tc.b}}
		if status, check := store.SettlementProgress(2, items); status != tc.status || check != "" {
			t.Errorf("unexpected progress %s/%s for %+v", status, check, tc)
		}
	}
}

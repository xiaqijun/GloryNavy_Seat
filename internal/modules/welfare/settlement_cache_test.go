package welfare

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

// Existing aggregate fixtures model a clean original PVP reference unless
// the individual test supplies single-payment evidence.
func testSingleLossLookup(ref string) bool { return strings.HasPrefix(ref, "PVP-") }

func TestSingleAliasBlocksHandoffAndBatchCopy(t *testing.T) {
	s, row, alias := repairedCase(t)
	ctx := t.Context()
	s.MainCharacterID = func(context.Context, string) (int64, error) { return 789, nil }
	s.PaymentSync = func(context.Context, string, int64, time.Time) (eve.ContractSyncHealth, error) {
		return eve.ContractSyncReady, nil
	}
	s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
		return map[int64]string{123: userID, 789: userID}, nil
	}
	s.PaymentCandidates = func(context.Context, string, int64, time.Time, []int64) ([]eve.DeliveryContract, bool, error) {
		return nil, false, nil
	}
	live := true
	s.PaymentContracts = func(_ context.Context, tx pgx.Tx, account string, recipient int64, ref string, since time.Time) ([]eve.DeliveryContract, error) {
		if ref != alias || !live {
			return nil, nil
		}
		if account != userID || recipient != 123 || !since.Equal(row.CreatedAt) {
			t.Fatal("lost original recipient")
		}
		return []eve.DeliveryContract{{ID: 4567, Title: alias, AssigneeID: 123, Status: "outstanding"}}, nil
	}
	assertHandoff := func(allowed bool) {
		t.Helper()
		items := []reviewqueue.Item{{Source: "welfare", ID: row.ID, Account: row.AccountID, Reference: row.Reference, State: row.State, Version: row.Version,
			Payload: raw(row), Actions: []string{"handoff", "revert_approval"}}}
		if err := s.RestrictMergedActions(ctx, items); err != nil || slices.Contains(items[0].Actions, "handoff") != allowed {
			t.Errorf("handoff should be %v, got %v: %v", allowed, items[0].Actions, err)
		}
	}
	assertHandoff(false)
	input := SettlementInput{RequestKey: key(90612), Items: []SettlementInputItem{{Source: "welfare", ID: row.ID}}}
	if _, err := s.CreateSettlementBatch(ctx, adminID, input); !errors.Is(err, ErrConflict) {
		t.Fatal("missed active alias", err)
	}
	live = false
	assertHandoff(true)
	view, err := s.CreateSettlementBatch(ctx, adminID, input)
	if err != nil || view.DuplicateCheck == nil || view.DuplicateCheck.State != "clear" {
		t.Fatal("clean check", view.DuplicateCheck, err)
	}
	live = true
	assertHandoff(false)
	view, err = s.SettlementBatch(ctx, adminID, view.Batch.ID)
	if err != nil || view.DuplicateCheck == nil || view.DuplicateCheck.State != "source_conflict" || len(view.DuplicateCheck.Candidates) > 0 {
		t.Fatal("copy must be blocked without leaking the original contract", view.DuplicateCheck, err)
	}
}

// A contract may arrive between two delivery worker passes. A waiting
// projection is insufficient evidence that the single payment is still safe.
func TestSettlementRechecksSingleContractCache(t *testing.T) {
	s, _ := fixture(t)
	ctx := t.Context()
	s.MainCharacterID = func(context.Context, string) (int64, error) { return 123, nil }
	row, err := store.Save(ctx, s.Pool, Case{
		AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved", Award: 21000,
		Detail: raw(Detail{CharacterID: 123, PaymentStatus: "waiting_contract"}), Keys: []string{},
	})
	if err != nil || row.Reference == "" {
		t.Fatal("missing single reference", err)
	}
	input := SettlementInput{RequestKey: key(90611), Items: []SettlementInputItem{{Source: "welfare", ID: row.ID}}}
	var rows []eve.DeliveryContract
	var lookupErr error
	s.PaymentContracts = func(_ context.Context, tx pgx.Tx, account string, recipient int64, ref string, since time.Time) ([]eve.DeliveryContract, error) {
		if ref != row.Reference {
			return nil, nil
		}
		if account != row.AccountID || recipient != 123 || !since.Equal(row.CreatedAt) {
			t.Fatal("wrong source scope")
		}
		return rows, lookupErr
	}
	single := eve.DeliveryContract{ID: 451, IssuerID: 456, AssigneeID: 123, Type: "item_exchange", Issued: row.CreatedAt.Add(time.Second), Title: row.Reference}
	assertBlocked := func(reason string) {
		t.Helper()
		if _, err := s.CreateSettlementBatch(ctx, adminID, input); err == nil {
			t.Fatalf("%s did not prevent a new batch", reason)
		}
		if _, err := store.SettlementBatchByRequestKey(ctx, s.Pool, adminID, input.RequestKey); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("unexpected batch after %s: %v", reason, err)
		}
	}
	for _, status := range []string{"outstanding", "finished", "unknown", "failed", "reversed"} {
		single.Status = status
		rows = []eve.DeliveryContract{single}
		assertBlocked(status)
	}
	single.Status = "deleted"
	rows = nil
	for i := 0; i < 11; i++ {
		single.ID++
		rows = append(rows, single)
	}
	assertBlocked("truncated")
	rows, lookupErr = nil, errors.New("cache unavailable")
	assertBlocked("cache unavailable")
	rows, lookupErr = []eve.DeliveryContract{single}, nil
	view, err := s.CreateSettlementBatch(ctx, adminID, input)
	if err != nil {
		t.Fatal(err)
	}
	single.Status = "finished"
	rows = []eve.DeliveryContract{single}
	batchPayment := eve.DeliveryContract{ID: 998, Title: view.Batch.SettlementReference, AssigneeID: 123, Status: "finished"}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if err := s.CompleteMergedDeliveryTx(ctx, tx, row.ID, batchPayment, adminID); !errors.Is(err, ErrConflict) {
		t.Fatalf("expected conflict on late payment, got %v", err)
	}
	unchanged, err := store.Read(ctx, tx, row.ID)
	if err != nil || unchanged.Version != row.Version || unchanged.State != "approved" {
		t.Fatal("late payment changed welfare source", err)
	}
}

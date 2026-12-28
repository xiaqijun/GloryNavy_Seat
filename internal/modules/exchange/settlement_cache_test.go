package exchange

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/exchange/internal/store"
)

func TestMergedOrderChecksStandaloneCacheBeforeDeliveryPoll(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	request := quote(shop, 22601)
	request.RecipientID = 4
	id, err := s.ClaimReward(ctx, member, request)
	if err != nil {
		t.Fatal(err)
	}
	original := installDelivery(t, s, id, 1, "outstanding")
	batch := *original
	batch.ID++
	batch.Title = "BATCH-20261228-000001"
	batch.Status = "finished"
	check := func(want error) {
		t.Helper()
		tx, err := s.Pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		if err := s.StartSettlementTx(ctx, tx, reviewer, member, id); !errors.Is(err, want) {
			t.Errorf("prepare with standalone %s: got %v, want %v", original.Status, err, want)
		}
		if err := s.CompleteMergedDeliveryTx(ctx, tx, id, batch, reviewer); !errors.Is(err, want) {
			t.Errorf("complete with standalone %s: got %v, want %v", original.Status, err, want)
		}
		d, err := store.ReadDelivery(ctx, tx, id)
		if err != nil {
			t.Fatal(err)
		}
		if want != nil && (d.Started || !withdrawable(d)) {
			t.Error("blocked merge wrote a start marker or a receipt")
		}
	}
	check(ErrConflict)
	original.Status = "finished"
	check(ErrConflict)
	original.Status = "cancelled"
	check(nil)
}

func TestDeliveryPollCannotClearNullEvidence(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	id, err := s.ClaimReward(ctx, manager, quote(shop, 22602))
	if err != nil {
		t.Fatal(err)
	}
	if err := store.SaveDelivery(ctx, s.Pool, id, "waiting_contract", json.RawMessage("null")); err != nil {
		t.Fatal(err)
	}
	if err := s.CheckDelivery(ctx, id); !errors.Is(err, ErrDeliveryPending) {
		t.Errorf("poll with unknown evidence: %v", err)
	}
	if h, err := s.Handoff(ctx, reviewer, id); err != nil || h.CanStart {
		t.Error("poll reopened single delivery", err)
	}
	if err := s.DecideOrder(ctx, manager, id, OrderDecision{State: "withdrawn", Version: 1, RequestKey: rewardKey(22603)}); !errors.Is(err, ErrDeliveryPending) {
		t.Errorf("withdraw with unknown evidence: %v", err)
	}
	assertShop(t, s, 10, 5, 0, 5, 1)
}

func TestMissingDeliveryDoesNotPermitRefundOrPollReset(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	id, err := s.ClaimReward(ctx, manager, quote(shop, 22604))
	if err != nil {
		t.Fatal(err)
	}
	requestCancel(t, s, manager, id, 22605)
	if _, err := s.Pool.Exec(ctx, "DELETE FROM exchange_deliveries WHERE order_id=$1", id); err != nil {
		t.Fatal(err)
	}
	if err := s.CheckDelivery(ctx, id); !errors.Is(err, ErrDeliveryPending) {
		t.Errorf("poll with missing receipt: %v", err)
	}
	c := OrderDecision{State: "cancelled", Version: 2, RequestKey: rewardKey(22606), Note: "checked", UndeliveredConfirmed: true}
	if err := s.DecideOrder(ctx, reviewer, id, c); !errors.Is(err, ErrDeliveryPending) {
		t.Errorf("cancel with missing receipt: %v", err)
	}
	assertShop(t, s, 10, 5, 0, 5, 1)
}

func TestCancelledReviewReopenChecksNewlyCachedContract(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	req := quote(shop, 22607)
	req.RecipientID = 4
	id, err := s.ClaimReward(ctx, member, req)
	if err != nil {
		t.Fatal(err)
	}
	requestCancel(t, s, member, id, 22608)
	if err := s.DecideOrder(ctx, reviewer, id, OrderDecision{Version: 2, RequestKey: rewardKey(22609), State: "pending", Note: "declined"}); err != nil {
		t.Fatal(err)
	}
	c := installDelivery(t, s, id, 1, "outstanding")
	change := OrderDecision{Version: 3, RequestKey: rewardKey(22610), State: "revert_cancel_review", Note: "mistaken rejection"}
	if err := s.DecideOrder(ctx, reviewer, id, change); !errors.Is(err, ErrDeliveryPending) {
		t.Fatalf("reopened a cancellation for an issued contract: %v", err)
	}
	c.Status = "rejected"
	if err := s.DecideOrder(ctx, reviewer, id, change); err != nil {
		t.Fatal(err)
	}
	deliveryState(t, s, id, "cancel_requested", "waiting_contract")
}

func TestMergedOrderUsesVerifiedIssuerAfterUnbinding(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	request := quote(shop, 22611)
	request.RecipientID = 4
	id, err := s.ClaimReward(ctx, member, request)
	if err != nil {
		t.Fatal(err)
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if err := s.StartSettlementTx(ctx, tx, reviewer, member, id); err != nil {
		t.Fatal(err)
	}
	c := *installDelivery(t, s, id, 1, "finished")
	c.Title = "BATCH-20261228-000002"
	c.ContentToken = "verified"
	s.Contracts = nil
	if err := s.CompleteMergedDeliveryTx(ctx, tx, id, c, manager); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("missing cache reader unexpectedly passed: %v", err)
	}
	c.OwnerID = c.IssuerID
	if err := s.CompleteMergedDeliveryTx(ctx, tx, id, c, manager); !errors.Is(err, ErrConflict) {
		t.Fatalf("bound recipient passed as unbound: %v", err)
	}
	s.Bindings = func(context.Context, pgx.Tx, []int64) ([]Binding, error) {
		return []Binding{{ID: c.IssuerID, UserID: manager}}, nil
	}
	if err := s.CompleteMergedDeliveryTx(ctx, tx, id, c, reviewer); !errors.Is(err, ErrConflict) {
		t.Fatalf("unrelated issuer passed recovery: %v", err)
	}
	if err := s.CompleteMergedDeliveryTx(ctx, tx, id, c, manager); err != nil {
		t.Fatalf("issuer-side recovery required recipient access: %v", err)
	}
}

func TestSettlementSourcesCheckOriginalRecipientCache(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	req := quote(shop, 22612)
	req.RecipientID = 2 // An alternate of account manager; the batch may pay the main.
	id, err := s.ClaimReward(ctx, manager, req)
	if err != nil {
		t.Fatal(err)
	}
	original := installDelivery(t, s, id, 3, "outstanding")
	read := s.Contracts
	reads := 0
	s.Contracts = func(ctx context.Context, tx pgx.Tx, account string, recipient int64, ref string, since time.Time) ([]eve.DeliveryContract, error) {
		reads++
		if tx != nil || account != manager || recipient != 2 || ref != original.Title || since.IsZero() {
			t.Fatal("wrong original contract lookup scope")
		}
		return read(ctx, tx, account, recipient, ref, since)
	}
	check := func(want bool) {
		t.Helper()
		rows, err := s.SettlementSources(ctx, manager, []int64{id})
		if err != nil || len(rows) != 1 || rows[0].Conflict != want {
			t.Fatalf("expected conflict=%t, got %+v %v", want, rows, err)
		}
	}
	check(true)
	original.Status = "cancelled"
	check(false)
	owners := s.Bindings
	s.Bindings = func(context.Context, pgx.Tx, []int64) ([]Binding, error) {
		return []Binding{{ID: 2, UserID: member}}, nil
	}
	if rows, err := s.SettlementSources(ctx, manager, []int64{id}); err == nil || len(rows) > 0 || reads != 2 {
		t.Fatal("checked a former recipient after rebinding", reads, err)
	}
	s.Bindings = owners
	s.Contracts = nil
	if rows, err := s.SettlementSources(ctx, manager, []int64{id}); !errors.Is(err, ErrUnavailable) || len(rows) > 0 {
		t.Fatal("missing cache reader released a batch", err)
	}
	if err := store.SaveDelivery(ctx, s.Pool, id, "awaiting_acceptance", []any{original}); err != nil {
		t.Fatal(err)
	}
	check(true)
}

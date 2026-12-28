package exchange

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
)

func TestUncertainExchangeContractBlocksRefundAndHandoff(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	req := quote(shop, 22701)
	req.RecipientID = 4
	id, err := s.ClaimReward(ctx, member, req)
	if err != nil {
		t.Fatal(err)
	}
	c := installDelivery(t, s, id, 1, "failed")
	for _, status := range []string{"failed", "reversed", "unknown"} {
		c.Status = status
		if h, err := s.Handoff(ctx, reviewer, id); err != nil || h.CanStart {
			t.Errorf("single handoff with %s contract: can start=%t, err=%v", status, h.CanStart, err)
		}
		tx, err := s.Pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		err = s.StartSettlementTx(ctx, tx, reviewer, member, id)
		if rollbackErr := tx.Rollback(ctx); rollbackErr != nil {
			t.Fatal(rollbackErr)
		}
		if !errors.Is(err, ErrConflict) {
			t.Errorf("batch with %s contract: %v", status, err)
		}
	}
	requestCancel(t, s, member, id, 22702)
	decision := OrderDecision{State: "cancelled", Version: 2, RequestKey: rewardKey(22703), Note: "verified", UndeliveredConfirmed: true}
	for _, status := range []string{"failed", "reversed"} {
		c.Status = status
		if err := s.DecideOrder(ctx, reviewer, id, decision); !errors.Is(err, ErrDeliveryPending) {
			t.Fatalf("refund with %s contract: %v", status, err)
		}
	}
	c.Status = "rejected"
	if err := s.DecideOrder(ctx, reviewer, id, decision); err != nil {
		t.Fatalf("explicit rejection should unblock refund: %v", err)
	}
}

func TestUnresolvedExchangeReceiptDoesNotClaimReplacement(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	req := quote(shop, 22704)
	req.RecipientID = 4
	id, err := s.ClaimReward(ctx, member, req)
	if err != nil {
		t.Fatal(err)
	}
	first := *installDelivery(t, s, id, 1, "outstanding")
	if err := s.CheckDelivery(ctx, id); err != nil {
		t.Fatal(err)
	}
	deliveryState(t, s, id, "pending", "awaiting_acceptance")
	next := first
	next.ID++
	next.Status = "finished"
	records := []eve.DeliveryContract{next}
	s.Contracts = func(context.Context, pgx.Tx, string, int64, string, time.Time) ([]eve.DeliveryContract, error) {
		return records, nil
	}
	check := func(status string, claimed bool) {
		t.Helper()
		if err := s.CheckDelivery(ctx, id); err != nil {
			t.Fatal(err)
		}
		state := "pending"
		if claimed {
			state = "fulfilled"
		}
		deliveryState(t, s, id, state, status)
		var got bool
		if err := s.Pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM eve_delivery_claims WHERE contract_id=$1)", next.ID).Scan(&got); err != nil || got != claimed {
			t.Errorf("replacement claimed=%t, want %t (%s): %v", got, claimed, status, err)
		}
	}
	check("evidence_unavailable", false)
	for _, status := range []string{"failed", "reversed", "unknown"} {
		first.Status = status
		records = []eve.DeliveryContract{first, next}
		check("multiple_contracts", false)
	}
	records[0].Status = "deleted"
	check("fulfilled", true)
}

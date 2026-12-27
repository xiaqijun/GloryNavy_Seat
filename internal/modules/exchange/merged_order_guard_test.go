package exchange

import (
	"context"
	"errors"
	"testing"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/exchange/internal/store"
)

func TestMergedSettlementGuardsIndividualHandoffAndRefund(t *testing.T) {
	ctx := context.Background()
	s, _, shop := rewardFixture(t)
	id, err := s.ClaimReward(ctx, manager, quote(shop, 22301))
	if err != nil {
		t.Fatal(err)
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if err := s.StartSettlementTx(ctx, tx, reviewer, manager, id); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	merged := true
	var lookupErr error
	var reads, writes int
	s.MergedSettlement = func(_ context.Context, tx pgx.Tx, orderID int64) (bool, error) {
		if orderID != id {
			t.Fatalf("lookup used order %d, want %d", orderID, id)
		}
		if tx == nil {
			reads++
		} else {
			writes++
		}
		return merged, lookupErr
	}
	if _, err = s.Handoff(ctx, member, id); !errors.Is(err, pgx.ErrNoRows) || reads != 0 {
		t.Fatal("batch membership checked before authorization", err, reads)
	}
	if h, err := s.Handoff(ctx, reviewer, id); !errors.Is(err, ErrConflict) || h != (Handoff{}) {
		t.Fatal("merged order exposed its original handoff", h, err)
	}
	if h, err := s.StartDelivery(ctx, reviewer, id, 1); !errors.Is(err, ErrConflict) || h != (Handoff{}) || reads != 1 || writes != 1 {
		t.Fatal("merged order reopened individually", h, err, reads, writes)
	}
	requestCancel(t, s, manager, id, 22302)
	cancel := OrderDecision{State: "cancelled", Version: 2, RequestKey: rewardKey(22303), Note: "checked", UndeliveredConfirmed: true}
	if err = s.DecideOrder(ctx, reviewer, id, cancel); !errors.Is(err, ErrDeliveryPending) || writes != 2 {
		t.Fatal("refund while merged", err, writes)
	}
	merged, lookupErr = false, ErrUnavailable
	if err = s.DecideOrder(ctx, reviewer, id, cancel); !errors.Is(err, ErrUnavailable) {
		t.Fatal("refunded without a successful lookup", err)
	}
	assertShop(t, s, 10, 5, 0, 5, 1)
	reject := OrderDecision{State: "pending", Version: 2, RequestKey: rewardKey(22304), Note: "already prepared"}
	if err = s.DecideOrder(ctx, reviewer, id, reject); err != nil {
		t.Fatal("could not decline cancellation", err)
	}
	if _, err = s.Handoff(ctx, reviewer, id); !errors.Is(err, ErrUnavailable) {
		t.Fatal("read ignored lookup failure", err)
	}
	if _, err = s.StartDelivery(ctx, reviewer, id, 3); !errors.Is(err, ErrUnavailable) {
		t.Fatal("reopened without checking batch membership", err)
	}
	lookupErr = nil
	if h, err := s.StartDelivery(ctx, reviewer, id, 3); err != nil || !h.Started || !h.CanStart || h.Reference == "" {
		t.Fatal("released order could not reopen", h, err)
	}
	requestCancel(t, s, manager, id, 22305)
	cancel.Version, cancel.RequestKey = 4, rewardKey(22306)
	if err := s.DecideOrder(ctx, reviewer, id, cancel); err != nil {
		t.Fatal("released order could not refund", err)
	}
	assertShop(t, s, 10, 0, 0, 10, 2)
}

func TestMergedSettlementPreservesStandaloneEvidence(t *testing.T) {
	ctx := context.Background()
	s, _, shop := rewardFixture(t)
	claim := quote(shop, 22311)
	claim.RecipientID = 4
	id, err := s.ClaimReward(ctx, member, claim)
	if err != nil {
		t.Fatal(err)
	}
	s.MergedSettlement = func(context.Context, pgx.Tx, int64) (bool, error) { return true, nil }
	installDelivery(t, s, id, 1, "outstanding")
	if err := s.CheckDelivery(ctx, id); err != nil {
		t.Fatal(err)
	}
	deliveryState(t, s, id, "pending", "awaiting_acceptance")
	sources, err := s.SettlementSources(ctx, member, []int64{id})
	if err != nil || len(sources) != 1 || !sources[0].Conflict {
		t.Fatal("single receipt did not block a second delivery", sources, err)
	}
}

func TestDeliveryRejectsOwnAlternateIssuer(t *testing.T) {
	ctx := context.Background()
	s, _, shop := rewardFixture(t)
	id, err := s.ClaimReward(ctx, manager, quote(shop, 22321))
	if err != nil {
		t.Fatal(err)
	}
	// Both characters 1 and 2 belong to the same administrator.
	c := installDelivery(t, s, id, 2, "outstanding")
	s.ClaimDelivery = func(context.Context, pgx.Tx, int64, string, int64) error {
		t.Fatal("self-delivery claimed a contract")
		return nil
	}
	for _, status := range []string{"outstanding", "finished"} {
		c.Status = status
		if err := s.CheckDelivery(ctx, id); err != nil {
			t.Fatal(err)
		}
		deliveryState(t, s, id, "pending", "issuer_unverified")
	}
	d, err := store.ReadDelivery(ctx, s.Pool, id)
	if err != nil || len(d.Evidence) < 3 {
		t.Fatal("discarded original contract evidence", err)
	}
	assertShop(t, s, 10, 5, 0, 5, 1)
}

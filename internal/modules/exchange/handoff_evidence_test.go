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

func TestHandoffRejectsNullOrTruncatedEvidence(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	id, err := s.ClaimReward(ctx, manager, quote(shop, 22500))
	if err != nil {
		t.Fatal(err)
	}
	if err := store.SaveDelivery(ctx, s.Pool, id, "waiting_contract", json.RawMessage("null")); err != nil {
		t.Fatal(err)
	}
	if h, err := s.Handoff(ctx, reviewer, id); err != nil || h.CanStart {
		t.Fatal("null evidence authorized a new delivery", h, err)
	}
	if _, err := s.StartDelivery(ctx, reviewer, id, 1); !errors.Is(err, ErrConflict) {
		t.Fatal("null evidence permitted delivery", err)
	}
	d, err := store.ReadDelivery(ctx, s.Pool, id)
	if err != nil || withdrawable(d) {
		t.Fatal("null evidence permitted withdrawal", err)
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	row, err := store.New(tx).LockRedemption(ctx, id)
	if err == nil {
		err = s.guardCancellation(ctx, tx, row)
	}
	_ = tx.Rollback(ctx)
	if !errors.Is(err, ErrDeliveryPending) {
		t.Fatal("null evidence permitted cancellation", err)
	}
	if err := store.SaveDelivery(ctx, s.Pool, id, "waiting_contract", []eve.DeliveryContract{}); err != nil {
		t.Fatal(err)
	}
	s.Contracts = func(context.Context, pgx.Tx, string, int64, string, time.Time) ([]eve.DeliveryContract, error) {
		rows := make([]eve.DeliveryContract, 11)
		for i := range rows {
			rows[i] = eve.DeliveryContract{ID: int64(i + 1), Status: "deleted"}
		}
		return rows, nil
	}
	if h, err := s.Handoff(ctx, reviewer, id); err != nil || h.CanStart {
		t.Fatal("truncated results authorized a new delivery", h, err)
	}
	if _, err := s.StartDelivery(ctx, reviewer, id, 1); !errors.Is(err, ErrConflict) {
		t.Fatal("truncated results permitted delivery", err)
	}
}

func TestHandoffChecksCachedContractsAndRecordedEvidence(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	request := quote(shop, 22501)
	request.RecipientID = 4
	id, err := s.ClaimReward(ctx, member, request)
	if err != nil {
		t.Fatal(err)
	}
	blocked := func(started bool) {
		t.Helper()
		h, err := s.Handoff(ctx, reviewer, id)
		if err != nil || h.Started != started || h.CanStart || h.Reference == "" {
			t.Fatalf("unsafe handoff for started=%t: %+v, %v", started, h, err)
		}
		if _, err := s.StartDelivery(ctx, reviewer, id, 1); !errors.Is(err, ErrConflict) {
			t.Fatalf("delivery start returned %v, want conflict", err)
		}
		d, err := store.ReadDelivery(ctx, s.Pool, id)
		if err != nil || d.Started != started {
			t.Fatal("blocked start changed the order", d, err)
		}
	}
	// The recipient cache can update before the delivery worker has run.
	empty := s.Contracts
	contract := installDelivery(t, s, id, 1, "outstanding")
	blocked(false)
	contract.Status = "deleted"
	if h, err := s.StartDelivery(ctx, reviewer, id, 1); err != nil || !h.Started || !h.CanStart {
		t.Fatal("a retired contract alone should not block dispatch", h, err)
	}
	contract.Status = "outstanding"
	if err := s.CheckDelivery(ctx, id); err != nil {
		t.Fatal(err)
	}
	deliveryState(t, s, id, "pending", "awaiting_acceptance")
	blocked(true)
	// Losing the live row does not supersede a saved receipt.
	lookup := s.Contracts
	s.Contracts = empty
	blocked(true)
	if err := s.CheckDelivery(ctx, id); err != nil {
		t.Fatal(err)
	}
	deliveryState(t, s, id, "pending", "evidence_unavailable")
	blocked(true)
	s.Contracts = lookup
	contract.Status = "cancelled"
	if err := s.CheckDelivery(ctx, id); err != nil {
		t.Fatal(err)
	}
	if h, err := s.StartDelivery(ctx, reviewer, id, 1); err != nil || !h.Started || !h.CanStart {
		t.Fatal("confirmed cancellation must allow reopening", h, err)
	}
}

func TestHandoffRejectsChangedCacheAtStart(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	id, err := s.ClaimReward(ctx, manager, quote(shop, 22502))
	if err != nil {
		t.Fatal(err)
	}
	if h, err := s.Handoff(ctx, reviewer, id); err != nil || !h.CanStart || h.Started {
		t.Fatal(h, err)
	}
	s.Contracts = func(_ context.Context, tx pgx.Tx, owner string, recipient int64, ref string, _ time.Time) ([]eve.DeliveryContract, error) {
		if tx == nil || owner != manager || recipient != 1 || ref == "" {
			t.Fatal("expected a scoped contract read in the start transaction")
		}
		return []eve.DeliveryContract{{ID: 22502, Status: "finished"}}, nil
	}
	if _, err := s.StartDelivery(ctx, reviewer, id, 1); !errors.Is(err, ErrConflict) {
		t.Fatal("completed contract appeared before dispatch", err)
	}
	d, err := store.ReadDelivery(ctx, s.Pool, id)
	if err != nil || d.Started {
		t.Fatal("failed dispatch changed the start marker", d, err)
	}
}

func TestHandoffUnavailableEvidenceAndCancellation(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	id, err := s.ClaimReward(ctx, manager, quote(shop, 22503))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.StartDelivery(ctx, reviewer, id, 1); err != nil {
		t.Fatal(err)
	}
	s.Contracts = func(context.Context, pgx.Tx, string, int64, string, time.Time) ([]eve.DeliveryContract, error) {
		return nil, ErrUnavailable
	}
	if h, err := s.Handoff(ctx, reviewer, id); !errors.Is(err, ErrUnavailable) || h.CanStart {
		t.Fatal("cache read failure exposed a handoff", h, err)
	}
	if _, err := s.StartDelivery(ctx, reviewer, id, 1); !errors.Is(err, ErrUnavailable) {
		t.Fatal("delivery reopened without evidence", err)
	}
	if h, err := s.Handoff(ctx, manager, id); err != nil || h.CanStart || h.Reference == "" {
		t.Fatal("owner must retain read-only access", h, err)
	}
	requestCancel(t, s, manager, id, 22504)
	if h, err := s.Handoff(ctx, reviewer, id); err != nil || h.CanStart || h.State != "cancel_requested" {
		t.Fatal("cancellation must retain read-only access", h, err)
	}
}

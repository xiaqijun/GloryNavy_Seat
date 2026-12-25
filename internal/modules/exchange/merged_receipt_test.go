package exchange

import (
	"context"
	"errors"
	"testing"
)

func TestMergedDeliveryRequiresOriginalContractOnReplay(t *testing.T) {
	ctx := t.Context()
	s, _, reward := rewardFixture(t)
	request := quote(reward, 675)
	request.RecipientID = 4
	id, err := s.ClaimReward(ctx, member, request)
	if err != nil {
		t.Fatal(err)
	}
	c := installDelivery(t, s, id, 1, "finished")
	if err := s.CheckDelivery(ctx, id); err != nil {
		t.Fatal(err)
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	other := *c
	other.ID++
	if err := s.CompleteMergedDeliveryTx(ctx, tx, id, other, manager); !errors.Is(err, ErrConflict) {
		t.Fatal("accepted a different contract for a fulfilled order", err)
	}
	if err := s.CompleteMergedDeliveryTx(ctx, tx, id, *c, manager); err != nil {
		t.Fatal(err)
	}
}

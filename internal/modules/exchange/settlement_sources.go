package exchange

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/exchange/internal/store"
)

// SettlementSource exposes only the immutable order amount and the risk of
// paying twice. Individual contract evidence remains private to exchange.
type SettlementSource struct {
	ID        int64
	ISKMinor  int64
	CreatedAt time.Time
	Conflict  bool
}

// SettlementSources is scoped to the authorized batch's owner and exact IDs.
// A missing or foreign order invalidates the entire read.
func (s *Service) SettlementSources(ctx context.Context, account string, ids []int64) ([]SettlementSource, error) {
	if _, err := uuid(account); err != nil || len(ids) > 100 {
		return nil, ErrInvalid
	}
	if len(ids) == 0 {
		return []SettlementSource{}, nil
	}
	rows, err := store.SettlementSourceRows(ctx, s.Pool, account, ids)
	if err != nil {
		return nil, err
	}
	if len(rows) != len(ids) {
		return nil, pgx.ErrNoRows
	}
	out := make([]SettlementSource, 0, len(rows))
	recipients := make(map[int64]struct{}, len(rows))
	blocked := false
	for _, row := range rows {
		o := row.Order
		var reward PhysicalReward
		if json.Unmarshal(o.RewardContent, &reward) != nil || !physicalSnapshotValid(reward) {
			return nil, ErrConflict
		}
		conflict := (o.State != "pending" && o.State != "cancel_requested") || settlementDeliveryConflict(row.Delivery)
		blocked = blocked || conflict
		recipients[o.RecipientID] = struct{}{}
		out = append(out, SettlementSource{
			ID: o.ID, ISKMinor: reward.ISKMinor, CreatedAt: o.CreatedAt.Time, Conflict: conflict,
		})
	}
	// Any recorded conflict already blocks the whole batch. A failed read
	// must not obscure that known conflict or turn it into an empty result.
	if blocked {
		return out, nil
	}
	if s.Bindings == nil || s.Contracts == nil {
		return nil, ErrUnavailable
	}
	// The batch may pay another pilot. Verify all original recipients before
	// reading any of their private EX contracts. One lookup per order, at
	// most 100 exact references, each bounded by the ESI store's 11-row cap.
	idsToCheck := make([]int64, 0, len(recipients))
	for id := range recipients {
		idsToCheck = append(idsToCheck, id)
	}
	bindings, err := s.Bindings(ctx, nil, idsToCheck)
	if err != nil {
		return nil, err
	}
	for _, b := range bindings {
		if b.UserID != account {
			return nil, pgx.ErrNoRows
		}
		delete(recipients, b.ID)
	}
	if len(recipients) != 0 {
		return nil, pgx.ErrNoRows
	}
	for i, row := range rows {
		o := row.Order
		if o.RecipientID <= 0 || o.SettlementReference == "" || o.CreatedAt.Time.IsZero() {
			return nil, ErrConflict
		}
		clear, err := s.handoffContractsClear(ctx, nil, o)
		if err != nil {
			return nil, err
		}
		if !clear {
			out[i].Conflict = true
			break
		}
	}
	return out, nil
}

// An order can still be pending while its own contract awaits acceptance.
// Allow only an empty check or conclusively retired evidence. Started alone
// is not evidence: the batch preparation itself sets that marker.
func settlementDeliveryConflict(d store.Delivery) bool {
	if d.Status != "waiting_contract" {
		return true
	}
	var evidence []eve.DeliveryContract
	if json.Unmarshal(d.Evidence, &evidence) != nil || evidence == nil {
		return true
	}
	for _, c := range evidence {
		if !deadContract(c) {
			return true
		}
	}
	return false
}

func guardSettlementDelivery(ctx context.Context, tx pgx.Tx, id int64) error {
	d, err := store.LockSettlementDelivery(ctx, tx, id)
	if err != nil {
		return err
	}
	if settlementDeliveryConflict(d) {
		return ErrConflict
	}
	return nil
}

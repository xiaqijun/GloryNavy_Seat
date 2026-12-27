package eve

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve/internal/store"
)

// PersonalPaymentCandidates returns hints from a recipient's local cache only.
// The title and items are for comparison inside the authorized workflow. A hint
// is not evidence of delivery, even when the game marks the contract finished.
func (h *ContractHTTP) PersonalPaymentCandidates(ctx context.Context, account string, recipient int64, since time.Time, amountsMinor []int64) ([]DeliveryContract, bool, error) {
	if account == "" || recipient <= 0 || since.IsZero() || len(amountsMinor) == 0 || len(amountsMinor) > 101 || h.LookupOwner == nil {
		return nil, false, pgx.ErrNoRows
	}
	for _, amount := range amountsMinor {
		if amount < 0 {
			return nil, false, pgx.ErrNoRows
		}
	}
	owner, err := h.LookupOwner(ctx, account, "character", recipient)
	if err != nil {
		return nil, false, err
	}
	if owner.Kind != "character" || owner.ID != recipient {
		return nil, false, pgx.ErrNoRows
	}

	const limit = 100
	rows, err := store.PaymentCandidateSnapshots(ctx, h.pool, recipient, since, amountsMinor, limit+1)
	if err != nil {
		return nil, false, err
	}
	truncated := len(rows) > limit
	if truncated {
		rows = rows[:limit]
	}
	out := make([]DeliveryContract, 0, len(rows))
	for _, row := range rows {
		c, err := decodeDelivery(row)
		if err != nil {
			return nil, false, err
		}
		c.Payload = nil
		c.ContentToken = ""
		out = append(out, c)
	}
	return out, truncated, nil
}

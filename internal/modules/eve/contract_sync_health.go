package eve

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve/internal/store"
)

type ContractSyncHealth string

const (
	ContractSyncReady       ContractSyncHealth = "ready"
	ContractSyncPending     ContractSyncHealth = "pending"
	ContractSyncFailed      ContractSyncHealth = "failed"
	ContractSyncReauthorize ContractSyncHealth = "reauthorize"
)

// PersonalContractSync diagnoses a missing match. It never establishes whether
// an EVE contract was issued, accepted or paid.
func (h *ContractHTTP) PersonalContractSync(ctx context.Context, account string, recipient int64, since time.Time) (ContractSyncHealth, error) {
	if account == "" || recipient <= 0 || h.LookupOwner == nil {
		return "", pgx.ErrNoRows
	}
	owner, err := h.LookupOwner(ctx, account, "character", recipient)
	if err != nil {
		return "", err
	}
	if owner.Kind != "character" || owner.ID != recipient {
		return "", pgx.ErrNoRows
	}
	s, err := store.ReadContractSyncSnapshot(ctx, h.pool, recipient, characterContractsScope)
	if errors.Is(err, pgx.ErrNoRows) {
		return ContractSyncPending, nil
	}
	if err != nil {
		return "", err
	}
	switch {
	case s.Reauthorize || s.Reason == "reauthorize" || s.Reason == "missing_scope" || s.Reason == "access_token_rejected":
		return ContractSyncReauthorize, nil
	case s.State == "failed" || s.State == "blocked" || s.Failures > 0:
		return ContractSyncFailed, nil
	// Reauthorizing reseeds the target without clearing the previous success.
	case s.LastSuccess == nil || (s.GrantStart != nil && s.LastSuccess.Before(*s.GrantStart)):
		return ContractSyncPending, nil
	case time.Since(*s.LastSuccess) >= 2*time.Hour:
		return ContractSyncFailed, nil
	case s.Paginating || s.State == "deferred" || s.LastSuccess.Before(since):
		return ContractSyncPending, nil
	default:
		return ContractSyncReady, nil
	}
}

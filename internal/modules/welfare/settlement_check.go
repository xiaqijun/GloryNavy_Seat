package welfare

import (
	"context"

	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func (s *Service) missingSettlementContract(ctx context.Context, b store.SettlementBatch, recipient int64) string {
	if s.PaymentSync == nil {
		return store.SettlementWaitingContractError
	}
	health, err := s.PaymentSync(ctx, b.AccountID, recipient, b.CreatedAt)
	if err != nil {
		return store.SettlementSyncError
	}
	switch health {
	case eve.ContractSyncReady:
		return store.SettlementNotFound
	case eve.ContractSyncPending:
		return store.SettlementSyncPending
	case eve.ContractSyncReauthorize:
		return store.SettlementReauthorize
	default:
		return store.SettlementSyncError
	}
}

package welfare

import (
	"context"
	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func settlementMatchesAnyReference(b store.SettlementBatch, c eve.DeliveryContract, recipients []int64, references []string) bool {
	for _, ref := range references {
		b.SettlementReference = ref
		if settlementContractMatches(b, c, recipients) {
			return true
		}
	}
	return false
}

func (s *Service) recordSettlementProgress(ctx context.Context, b store.SettlementBatch, contract *eve.DeliveryContract, detail string) error {
	var id, recipient *int64
	if contract != nil {
		id, recipient = &contract.ID, &contract.AssigneeID
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	if err = store.LockSettlementLease(ctx, tx, b); err != nil {
		return err
	}
	if pinned := frozenSettlementRecipient(b); pinned != 0 {
		keepsOriginal := contract != nil && contract.ID == *b.ContractID && contract.AssigneeID == pinned &&
			(detail == store.SettlementAwaitingAcceptanceError || detail == store.SettlementMultipleError ||
				detail == settlementIssuerHold || detail == settlementStatusHold)
		if !keepsOriginal {
			// Progress is persisted independently of final settlement. A partial
			// refresh must not unpin the original before the next verification.
			retired, err := s.confirmSettlementRetirement(ctx, tx, b, pinned)
			if err != nil || !retired {
				return err
			}
		}
	}
	if err = store.RecordSettlementProgress(ctx, tx, b.ID, id, recipient, detail); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Service) confirmSettlementRetirement(ctx context.Context, tx pgx.Tx, b store.SettlementBatch, pinned int64) (bool, error) {
	aliases, err := store.SettlementReferenceAliases(ctx, tx, b.ID, b.SettlementReference)
	if err != nil {
		return false, err
	}
	retired := false
	for _, ref := range append([]string{b.SettlementReference}, aliases...) {
		rows, err := s.PaymentContracts(ctx, tx, b.AccountID, pinned, ref, b.CreatedAt)
		if err != nil {
			return false, err
		}
		if len(rows) >= 11 {
			return false, nil
		}
		for _, row := range rows {
			if row.ID != *b.ContractID {
				continue
			}
			if !settlementContractTitleMatches(row.Title, ref) || !retiresPinnedSettlement(b, pinned, row) {
				return false, nil
			}
			retired = true
		}
	}
	return retired, nil
}

func settlementDeadMessage(status string) string {
	switch status {
	case "deleted":
		return store.SettlementDeletedError
	case "cancelled":
		return store.SettlementCancelledError
	case "rejected":
		return store.SettlementRejectedError
	default:
		return store.SettlementFailedError
	}
}

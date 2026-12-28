package welfare

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func (s *Service) settlementRecipientBound(ctx context.Context, account string, id int64) (bool, error) {
	owners, err := s.PaymentBindings(ctx, nil, []int64{id})
	if err != nil {
		return false, err
	}
	if owner := owners[id]; owner != "" {
		if owner != account {
			return false, ErrConflict
		}
		return true, nil
	}
	// This path still goes through the normal personal-contract object guard.
	if s.MainCharacterID != nil {
		main, err := s.MainCharacterID(ctx, account)
		return main == id, err
	}
	return false, nil
}

// A recorded contract ID alone is insufficient: invalid and cancelled
// contracts also appear in progress reports. Require the previously verified
// awaiting-acceptance state for the entire batch. Never query an unbound
// recipient's private contracts or initialize a new payment from issuer data.
func (s *Service) reconcileIssuedSettlement(ctx context.Context, b store.SettlementBatch, items []store.SettlementItem, recipient int64, references []string) error {
	if b.ContractID == nil || *b.ContractID <= 0 || b.ContractRecipientID == nil || *b.ContractRecipientID != recipient ||
		b.ActorID == "" || b.ActorID == b.AccountID || s.Characters == nil ||
		store.SettlementDeliveryStatus(b.TotalCount, items) != store.SettlementAwaitingAcceptance {
		return ErrSettlementUnsupported
	}
	for _, item := range items {
		if item.BatchID != b.ID || item.State != "pending" {
			return ErrConflict
		}
	}
	if err := s.admin(ctx, b.ActorID); err != nil {
		return err
	}
	pilots, err := s.Characters(ctx, b.ActorID)
	if err != nil {
		return err
	}
	ids := []int64{recipient}
	for _, pilot := range pilots {
		if pilot.ID > 0 && pilot.AccountID == b.ActorID {
			ids = append(ids, pilot.ID)
		}
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	// Fence ownership before locking ESI contract headers and item evidence.
	owners, err := s.PaymentBindings(ctx, tx, ids)
	if err != nil {
		return err
	}
	if owners[recipient] != "" {
		return ErrConflict
	}
	var match eve.DeliveryContract
	for _, pilot := range ids[1:] {
		if owners[pilot] != b.ActorID {
			return ErrConflict
		}
		for _, ref := range references {
			rows, err := s.PaymentContracts(ctx, tx, b.ActorID, pilot, ref, b.CreatedAt)
			if err != nil {
				return err
			}
			if len(rows) >= 11 {
				return ErrConflict
			}
			for _, c := range rows {
				if !settlementContractTitleMatches(c.Title, ref) || (settlementContractDead(c.Status) && c.ID != *b.ContractID) {
					continue
				}
				if c.ID != *b.ContractID || c.OwnerKind != "character" || c.OwnerID != pilot || c.IssuerID != pilot ||
					c.Issued.Before(b.CreatedAt) || c.ContentToken == "" || (match.ID != 0 && match.ContentToken != c.ContentToken) {
					return ErrConflict
				}
				match = c
			}
		}
	}
	if match.ID == 0 || match.Status == "outstanding" {
		// Keep the last verified contract and its retry lease intact.
		return nil
	}
	if settlementContractDead(match.Status) && match.AssigneeID == recipient {
		if err := store.LockSettlementLease(ctx, tx, b); err != nil {
			return err
		}
		if err := store.RecordSettlementProgress(ctx, tx, b.ID, b.ContractID, b.ContractRecipientID, settlementDeadMessage(match.Status)); err != nil {
			return err
		}
		return tx.Commit(ctx)
	}
	completed, err := time.Parse(time.RFC3339, match.Completed)
	if err != nil || match.Status != "finished" || match.AcceptorID != recipient || completed.Before(match.Issued) ||
		completed.After(time.Now().Add(time.Minute)) || !settlementMatchesAnyReference(b, match, []int64{recipient}, references) {
		return ErrConflict
	}
	return s.finishAggregateSettlement(ctx, tx, b, items, match, b.ActorID)
}

func (s *Service) finishAggregateSettlement(ctx context.Context, tx pgx.Tx, b store.SettlementBatch, items []store.SettlementItem, contract eve.DeliveryContract, issuer string) error {
	if len(items) == 0 || len(items) != b.TotalCount || issuer == b.AccountID {
		return ErrConflict
	}
	if err := s.admin(ctx, issuer); err != nil {
		return err
	}
	if err := store.LockSettlementLease(ctx, tx, b); err != nil {
		return err
	}
	if err := s.ClaimDelivery(ctx, tx, contract.ID, "welfare", b.ID); err != nil {
		return err
	}
	if err := store.SetSettlementContract(ctx, tx, b.ID, contract.ID, contract.AssigneeID); err != nil {
		return err
	}
	changed := make([]SettlementInputItem, 0, len(items))
	for _, item := range items {
		if item.State == "completed" {
			continue
		}
		var err error
		switch item.Source {
		case "welfare":
			err = s.SettlementCompleteTx(ctx, tx, item.SourceID, contract, issuer)
		case "exchange":
			err = s.ExchangeSettlementCompleteTx(ctx, tx, item.SourceID, contract, issuer)
		default:
			return ErrConflict
		}
		if err != nil {
			return err
		}
		if err = store.MarkSettlementItem(ctx, tx, item.ID, "completed", ""); err != nil {
			return err
		}
		changed = append(changed, SettlementInputItem{Source: item.Source, ID: item.SourceID})
	}
	if _, err := store.RefreshSettlementBatch(ctx, tx, b.ID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	// Both sources share the receipt. Publish only committed changes together
	// so an index failure can never roll back or retry the payment.
	if s.AfterSettlementChange != nil && len(changed) != 0 {
		s.AfterSettlementChange(ctx, changed)
	}
	return nil
}

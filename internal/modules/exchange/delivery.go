package exchange

import (
	"context"
	"encoding/json"
	"errors"
	"math/big"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/exchange/internal/store"
)

var ErrDeliveryPending = errors.New("delivery must be resolved before cancellation")

func deadContract(c eve.DeliveryContract) bool {
	// A failure or reversal alone does not establish that nothing was delivered.
	return c.ID > 0 && slices.Contains([]string{"cancelled", "deleted", "rejected"}, c.Status)
}
func zeroISK(v string) bool { n, ok := new(big.Rat).SetString(v); return ok && n.Sign() == 0 }

// Strict multiset comparison: extra items, requested items, BPCs and partial evidence
// never silently satisfy a delivery. Fits use their saved composition, not current library data.
func deliveryStatus(row store.ExchangeRedemption, c eve.DeliveryContract) string {
	if c.Type != "item_exchange" || c.AssigneeID != row.RecipientID || c.IssuerID <= 0 || c.IssuerID == row.RecipientID || strings.TrimSpace(c.Title) != row.SettlementReference || c.Issued.Before(row.CreatedAt.Time) {
		return "mismatch"
	}
	if c.AcceptorID != 0 && c.AcceptorID != row.RecipientID {
		return "mismatch"
	}
	if !c.ItemsReady {
		return "waiting_items"
	}
	matched, err := MatchRewardDelivery(row.RewardContent, c)
	if err != nil || !matched {
		return "mismatch"
	}
	if c.Status == "finished" {
		at, e := time.Parse(time.RFC3339, c.Completed)
		if e != nil || at.Before(c.Issued) || at.After(time.Now().Add(time.Minute)) || c.AcceptorID != row.RecipientID {
			return "mismatch"
		}
		return "fulfilled"
	}
	if c.Status == "outstanding" {
		return "awaiting_acceptance"
	}
	return "mismatch"
}

// ReadDelivery provides a display fallback for a missing snapshot. A poll
// or refund must never turn that fallback, or JSON null, into proof of no delivery.
func lockedOrderEvidence(ctx context.Context, tx pgx.Tx, id int64) (string, []eve.DeliveryContract, error) {
	old, err := store.LockSettlementDelivery(ctx, tx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil, ErrDeliveryPending
	}
	if err != nil {
		return "", nil, err
	}
	var previous []eve.DeliveryContract
	if err := json.Unmarshal(old.Evidence, &previous); err != nil || previous == nil {
		return "", nil, ErrDeliveryPending
	}
	return old.Status, previous, nil
}

// Called by the shared River worker; no network fetches occur in this transaction.
func (s *Service) CheckDelivery(ctx context.Context, id int64) error {
	if s.Contracts == nil || s.ClaimDelivery == nil || s.Bindings == nil || s.LockAccounts == nil {
		return ErrUnavailable
	}
	before, e := store.New(s.Pool).Redemption(ctx, id)
	if e != nil {
		return e
	}
	if before.State != "pending" && before.State != "cancel_requested" {
		return nil
	}
	// Collect identity locks before wallet/order locks to match account merge ordering.
	preview, e := s.Contracts(ctx, nil, before.AccountID.String(), before.RecipientID, before.SettlementReference, before.CreatedAt.Time)
	if e != nil {
		return s.deliveryReadFailure(ctx, id, e)
	}
	ids := []int64{before.RecipientID}
	for _, c := range preview {
		ids = append(ids, c.IssuerID)
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(context.Background())
	bindings, e := s.Bindings(ctx, tx, ids)
	if e != nil {
		return e
	}
	owners := map[int64]string{}
	accounts := []string{before.AccountID.String()}
	for _, b := range bindings {
		owners[b.ID] = b.UserID
		accounts = append(accounts, b.UserID)
	}
	if owners[before.RecipientID] != before.AccountID.String() {
		return pgx.ErrNoRows
	}
	if e = s.LockAccounts(ctx, tx, accounts); e != nil {
		return e
	}
	q := store.New(tx)
	if e = q.LockAccount(ctx, before.AccountID.String()); e != nil {
		return e
	}
	row, e := q.LockRedemption(ctx, id)
	if e != nil {
		return e
	}
	if row.AccountID != before.AccountID || row.Version != before.Version {
		return ErrConflict
	}
	if row.State != "pending" && row.State != "cancel_requested" {
		return nil
	}
	evidence, e := s.Contracts(ctx, tx, row.AccountID.String(), row.RecipientID, row.SettlementReference, row.CreatedAt.Time)
	if e != nil {
		return e
	}
	oldStatus, previous, e := lockedOrderEvidence(ctx, tx, id)
	if e != nil {
		return e
	}
	status := "waiting_contract"
	live := []eve.DeliveryContract{}
	for _, c := range evidence {
		if !deadContract(c) {
			live = append(live, c)
		}
	}
	var issuer string
	if len(evidence) >= 11 || len(live) > 1 {
		status = "multiple_contracts"
	} else if len(live) == 1 {
		c := live[0]
		status = deliveryStatus(row, c)
		issuer = owners[c.IssuerID]
		// A newly discovered issuer wasn't locked, so retry after collecting its identity.
		if !slices.Contains(ids, c.IssuerID) {
			return ErrConflict
		}
		if issuer == "" || issuer == row.AccountID.String() {
			status = "issuer_unverified"
		} else if e = s.shopAdmin(ctx, issuer); e != nil {
			if !errors.Is(e, pgx.ErrNoRows) {
				return e
			}
			status = "issuer_unverified"
		}
	}
	// Keep prior evidence if a still-live contract disappears from the source cache.
	for _, past := range previous {
		if deadContract(past) {
			continue
		}
		found := false
		for _, current := range evidence {
			if current.ID == past.ID {
				found = true
				break
			}
		}
		if !found {
			status = "evidence_unavailable"
			evidence = append(evidence, past)
		}
	}

	// Claims are permanent. Do not reserve a replacement while a previous
	// receipt is missing, even if the only visible contract looks complete.
	if status == "fulfilled" || status == "awaiting_acceptance" {
		if e = s.ClaimDelivery(ctx, tx, live[0].ID, "exchange", id); e != nil {
			if !errors.Is(e, eve.ErrDeliveryClaimed) {
				return e
			}
			status = "contract_claimed"
		}
	}
	if e = store.SaveDelivery(ctx, tx, id, status, evidence); e != nil {
		return e
	}
	if status == "fulfilled" {
		actor, _ := uuid(issuer)
		if e = q.DecideRedemption(ctx, store.DecideRedemptionParams{ID: id, State: "fulfilled", Note: "", DecidedBy: actor}); e != nil {
			return e
		}
		if e = store.DeliveryAudit(ctx, tx, id, issuer, evidence); e != nil {
			return e
		}
	}
	// Do not invalidate the approval cache for every unchanged River poll.
	// A change in evidence presence can disable a revert even at equal status.
	if status == "fulfilled" || oldStatus != status || (len(previous) == 0) != (len(evidence) == 0) {
		return s.commitOrder(ctx, tx, id)
	}
	return tx.Commit(ctx)
}

// CompleteMergedDeliveryTx finalizes one order after welfare has matched the
// aggregate batch contract. The contract claim itself is made once by the
// batch coordinator; this method only writes this order's evidence and state.
func (s *Service) CompleteMergedDeliveryTx(ctx context.Context, tx pgx.Tx, id int64, c eve.DeliveryContract, actor string) error {
	q := store.New(tx)
	row, err := q.LockRedemption(ctx, id)
	if err != nil {
		return err
	}
	if row.State == "fulfilled" {
		old, err := store.ReadDelivery(ctx, tx, row.ID)
		if err != nil {
			return err
		}
		var evidence []eve.DeliveryContract
		if err := json.Unmarshal(old.Evidence, &evidence); err != nil {
			return err
		}
		if len(evidence) == 1 && c.ID > 0 && evidence[0].ID == c.ID {
			return nil
		}
		return ErrConflict
	}
	if row.State != "pending" && row.State != "cancel_requested" {
		return ErrConflict
	}
	// A standalone contract may have appeared after the batch was prepared.
	// The host only supplies issuer-side evidence for a verified, pinned
	// contract after unbinding. Never read that recipient's private cache.
	issuerRecovery := c.OwnerKind == "character" && c.OwnerID > 0 && c.OwnerID == c.IssuerID &&
		c.AssigneeID == row.RecipientID && c.AcceptorID == c.AssigneeID && c.Status == "finished" && c.ContentToken != ""
	if issuerRecovery {
		// The coordinator has already locked both IDs in this transaction.
		// Check the binding result again here before skipping the EX cache.
		if s.Bindings == nil {
			return ErrUnavailable
		}
		owners, err := s.Bindings(ctx, tx, []int64{row.RecipientID, c.IssuerID})
		if err != nil {
			return err
		}
		if len(owners) != 1 || owners[0].ID != c.IssuerID || owners[0].UserID != actor || actor == row.AccountID.String() {
			return ErrConflict
		}
	} else {
		clear, err := s.handoffContractsClear(ctx, tx, row)
		if err != nil {
			return err
		}
		if !clear {
			return ErrConflict
		}
	}
	if err := guardSettlementDelivery(ctx, tx, id); err != nil {
		return err
	}
	if err := store.SaveDelivery(ctx, tx, id, "fulfilled", []eve.DeliveryContract{c}); err != nil {
		return err
	}
	decidedBy, err := uuid(actor)
	if err != nil {
		return err
	}
	if err := q.DecideRedemption(ctx, store.DecideRedemptionParams{ID: id, State: "fulfilled", Note: "", DecidedBy: decidedBy}); err != nil {
		return err
	}
	return store.DeliveryAudit(ctx, tx, id, actor, []eve.DeliveryContract{c})
}

func (s *Service) deliveryReadFailure(ctx context.Context, id int64, cause error) error {
	// Keep the last good evidence. The list must distinguish a blocked read from no contract.
	e := store.MarkDeliveryUnavailable(ctx, s.Pool, id)
	if e != nil {
		return e
	}
	if s.AfterOrderChange != nil {
		s.AfterOrderChange(ctx, id)
	}
	return cause
}

// Under the same order lock as fulfillment, reject cancellation while any cached
// contract can still deliver. The separate human attestation covers unsynced game state.
func (s *Service) guardCancellation(ctx context.Context, tx pgx.Tx, row store.ExchangeRedemption) error {
	if err := s.guardIndividualOrder(ctx, tx, row.ID, ErrDeliveryPending); err != nil {
		return err
	}
	if s.Contracts == nil {
		return ErrUnavailable
	}
	contracts, e := s.Contracts(ctx, tx, row.AccountID.String(), row.RecipientID, row.SettlementReference, row.CreatedAt.Time)
	if e != nil {
		return e
	}
	if len(contracts) >= 11 {
		return ErrDeliveryPending
	}
	for _, c := range contracts {
		if !deadContract(c) {
			return ErrDeliveryPending
		}
	}
	_, previous, e := lockedOrderEvidence(ctx, tx, row.ID)
	if e != nil {
		return e
	}
	for _, c := range previous {
		if deadContract(c) {
			continue
		}
		found := false
		for _, now := range contracts {
			if now.ID == c.ID && deadContract(now) {
				found = true
			}
		}
		if !found {
			return ErrDeliveryPending
		}
	}
	return nil
}

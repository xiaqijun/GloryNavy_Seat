package welfare

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

// An approved cancellation released the entitlement. Reopening it reserves
// that entitlement immediately, before any delivery checks can run again.
func (s *Service) revertCancelReview(ctx context.Context, tx pgx.Tx, actor string, v *Case, d *Detail, c Command) error {
	if actor == v.AccountID {
		return pgx.ErrNoRows
	}
	if !automaticFulfillment(v.Kind) || d.Cancellation == nil {
		return ErrConflict
	}
	if v.State == "cancelled" && d.Cancellation.Decision == "approved" {
		if !c.ConfirmedNotDelivered {
			return ErrInvalid
		}
		batched, err := store.ReversionBatchExists(ctx, tx, v.ID)
		if err != nil {
			return err
		}
		if batched {
			return ErrConflict
		}
		if _, err = s.guardLossCancellation(ctx, tx, actor, *v, *d); err != nil {
			return err
		}
		data, err := store.LastCancellationRequest(ctx, tx, v.ID)
		if err != nil {
			return err
		}
		var before Case
		if err = json.Unmarshal(data, &before); err != nil {
			return err
		}
		if before.ID != v.ID || before.AccountID != v.AccountID || before.Kind != v.Kind || before.CorporationID != v.CorporationID || before.State != "cancel_requested" {
			return ErrConflict
		}
		if cashLoss(v.Kind) {
			if err = s.checkRestoredLossQuota(ctx, tx, *v); err != nil {
				return err
			}
		}
		if err = checkReopenedEligibility(ctx, tx, *v, *d); err != nil {
			return err
		}
		claimed := 0
		for _, key := range before.Keys {
			if strings.HasPrefix(key, "delivery:") {
				continue
			}
			if err = store.Claim(ctx, tx, key, v.ID); err != nil {
				return normalize(err)
			}
			v.Keys = append(v.Keys, key)
			claimed++
		}
		// Activity cases reserve a claim by state, without a claim key.
		if claimed == 0 && !isActivity(v.Kind) {
			return ErrConflict
		}
	} else if !slices.Contains([]string{"approved", "executing"}, v.State) || d.Cancellation.Decision != "rejected" {
		return ErrConflict
	}
	d.Cancellation.Decision, d.Cancellation.Reviewer, d.Cancellation.ReviewNote = "", "", ""
	d.Cancellation.ReviewedAt = nil
	v.State = "cancel_requested"
	return store.ScheduleDelivery(ctx, tx, v.ID, time.Now().UTC())
}

// The cancelled case is still excluded from usage under the publication
// lock. Restore its frozen award to the original approval month, preserving
// the existing daily allocation and the original approval's consent.
func (s *Service) checkRestoredLossQuota(ctx context.Context, tx pgx.Tx, v Case) error {
	_, cfg, err := s.lossPolicy(ctx, tx, v.CorporationID, v.Kind)
	if err != nil || quotaCap(cfg.LossMonthlyCapMinor) == 0 {
		return err
	}
	at, err := store.LatestLossApprovalTime(ctx, tx, v.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrConflict
	}
	if err != nil {
		return err
	}
	_, _, _, _, start, end := lossQuotaPeriods(at)
	used, err := store.ApprovedLossTotal(ctx, tx, v.AccountID, v.CorporationID, v.Kind, start, end)
	if err != nil {
		return err
	}
	pending, err := store.PendingLosses(ctx, tx, v.AccountID, v.CorporationID)
	if err != nil {
		return err
	}
	var reserved int64
	for _, candidate := range pending {
		if candidate.Kind == v.Kind && !candidate.CreatedAt.Before(start) && candidate.CreatedAt.Before(end) {
			reserved = quotaAdd(reserved, pendingLossAward(candidate, cfg))
		}
	}
	month := quotaPeriod(used, reserved, cfg.LossMonthlyCapMinor)
	if month.RemainingMinor != nil && v.Award > *month.RemainingMinor {
		return ErrLossMonthlyQuota
	}
	return nil
}

// Released cases are absent from the eligibility queries. Recheck under
// the publication lock before restoring the case or any of its claim keys.
func checkReopenedEligibility(ctx context.Context, tx pgx.Tx, v Case, d Detail) error {
	switch {
	case isGrowth(v.Kind):
		occupied, err := store.GrowthOccupied(ctx, tx, v.AccountID, v.Kind, d.ShipTypeID, v.ID)
		if err != nil {
			return err
		}
		if occupied {
			return ErrGrowthClaimed
		}
	case isSuper(v.Kind):
		occupied, err := store.CapitalOccupied(ctx, tx, v.AccountID, v.Kind, d.ContractID, v.ID)
		if err != nil {
			return err
		}
		if occupied {
			return ErrConflict
		}
		member, err := store.Profile(ctx, tx, v.AccountID)
		if err != nil {
			return err
		}
		if member.History[v.Kind] == "used" {
			return ErrRule
		}
	case isActivity(v.Kind):
		return checkActivityClaim(ctx, tx, v, d)
	}
	return nil
}

// revertApproval leaves the original decision, payment evidence and quota
// snapshot intact in the reversion history, under the publication lock.
func (s *Service) revertApproval(ctx context.Context, tx pgx.Tx, actor string, v *Case, d *Detail, c Command) error {
	if actor == v.AccountID {
		return pgx.ErrNoRows
	}
	if v.Kind == "grant" || !slices.Contains([]string{"approved", "executing", "rejected"}, v.State) {
		return ErrConflict
	}
	batched, err := store.ReversionBatchExists(ctx, tx, v.ID)
	if err != nil {
		return err
	}
	if batched {
		return ErrConflict
	}
	if v.State == "rejected" {
		if err = checkReopenedEligibility(ctx, tx, *v, *d); err != nil {
			return err
		}
	}
	contracts := []eve.DeliveryContract{}
	if v.State != "rejected" {
		if !c.ConfirmedNotDelivered {
			return ErrInvalid
		}
		if automaticFulfillment(v.Kind) {
			contracts, err = s.guardLossCancellation(ctx, tx, actor, *v, *d)
			if err != nil {
				return err
			}
		} else if d.Delivery != nil || d.Receipt != "" || v.State == "executing" {
			return ErrDelivery
		}
	}
	encoded, err := json.Marshal(contracts)
	if err != nil {
		return err
	}
	if err = store.ArchiveApprovalReversion(ctx, tx, actor, c.RequestKey, *v, encoded); err != nil {
		return err
	}
	if err = store.RemoveRevertedQuota(ctx, tx, v.ID); err != nil {
		return err
	}
	if err = store.ReleaseEntitlements(ctx, tx, v.ID); err != nil {
		return err
	}
	v.Keys = slices.DeleteFunc(v.Keys, func(key string) bool { return !strings.HasPrefix(key, "delivery:") })
	v.Award = 0
	v.State = "submitted"
	d.LossQuotaApproval, d.Cancellation, d.Delivery = nil, nil, nil
	d.ContractStatus = ""
	d.PaymentStatus, d.Receipt, d.Reviewer, d.Executor, d.ReviewNote = "", "", "", "", ""
	return nil
}

// Recheck old contracts before any new approval, including an old linked
// contract whose cancellation has disappeared from the local cache.
func (s *Service) guardRevertedApproval(ctx context.Context, tx pgx.Tx, actor string, v Case, d Detail) error {
	if !automaticFulfillment(v.Kind) {
		return nil
	}
	history, err := store.ApprovalReversionEvidence(ctx, tx, v.ID)
	if err != nil || len(history) == 0 {
		return err
	}
	var observed []eve.DeliveryContract
	for _, prior := range history {
		var old Detail
		if err = json.Unmarshal(prior.Detail, &old); err != nil {
			return err
		}
		if old.CharacterID != d.CharacterID {
			return ErrConflict
		}
		var candidates []eve.DeliveryContract
		if err = json.Unmarshal(prior.Contracts, &candidates); err != nil {
			return err
		}
		observed = append(observed, candidates...)
		if old.Delivery != nil {
			observed = append(observed, old.Delivery.Contract)
		}
		if old.Cancellation != nil {
			observed = append(observed, old.Cancellation.Contracts...)
		}
	}
	_, err = s.guardLossCancellation(ctx, tx, actor, v, d, observed...)
	return err
}

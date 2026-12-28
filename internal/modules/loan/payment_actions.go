package loan

import (
	"context"
	"errors"
	"time"

	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

type paymentEligibility struct {
	repaymentNotBefore                  time.Time
	disburse, repay, officerUnavailable bool
	officers                            []paymentOfficer
}

type paymentOfficer struct {
	ID     int64  `json:"id,string"`
	Name   string `json:"name"`
	IsMain bool   `json:"is_main"`
}

// The caller has checked loan visibility. A missing or stale eligibility source
// must not prevent viewing a receipt or grant permission to record a payment.
func (s *Service) paymentActions(ctx context.Context, db store.DBTX, pool store.Pool, c store.Case, manager bool) paymentEligibility {
	if !pool.IsShared || s.ReadContractTx == nil || s.Contracts == nil {
		return paymentEligibility{}
	}
	if manager && c.State == "approved" && fundingReady(ctx, db, c) == nil {
		return paymentEligibility{disburse: true}
	}
	if c.State == "active" || c.State == "defaulted" {
		if start, err := repaymentNotBefore(ctx, db, c); err == nil {
			return paymentEligibility{repay: true, repaymentNotBefore: start}
		}
	}
	return paymentEligibility{}
}

// Directory callbacks may use a different connection. Only consult them
// after closing the loan snapshot so concurrent readers cannot starve the pool.
func (s *Service) withPaymentOfficers(ctx context.Context, pool store.Pool, c store.Case, actions paymentEligibility) paymentEligibility {
	if !actions.repay && !actions.disburse {
		return paymentEligibility{}
	}
	owned, err := s.ownsCharacter(ctx, c.BorrowerAccountID, c.BorrowerCharacterID)
	if err != nil || !owned {
		return paymentEligibility{}
	}
	officers, err := s.poolOfficers(ctx, pool)
	if err != nil {
		return paymentEligibility{officerUnavailable: errors.Is(err, ErrOfficer)}
	}
	var eligible []paymentOfficer
	for _, officer := range officers {
		if independentOfficer(officer, c) {
			eligible = append(eligible, paymentOfficer{ID: officer.ID, Name: officer.Name, IsMain: officer.IsMain})
		}
	}
	if len(eligible) == 0 {
		return paymentEligibility{officerUnavailable: true}
	}
	actions.officers = eligible
	return actions
}

func independentOfficer(officer Character, c store.Case) bool {
	return officer.ID > 0 && officer.ID != c.BorrowerCharacterID &&
		officer.AccountID != "" && officer.AccountID != c.BorrowerAccountID
}

func fundingReady(ctx context.Context, db store.DBTX, c store.Case) error {
	if c.State != "approved" || c.FundedAt != nil {
		return ErrConflict
	}
	exists, err := store.HasPaymentIntents(ctx, db, c.ID)
	if err != nil {
		return err
	}
	if exists {
		return ErrConflict
	}
	pending, err := store.PendingPledge(ctx, db, c.ID)
	if err != nil {
		return err
	}
	if pending {
		return ErrCoverage
	}
	return nil
}

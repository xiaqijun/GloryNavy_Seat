package loan

import (
	"context"
	"errors"

	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

type paymentEligibility struct {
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
func (s *Service) paymentActions(ctx context.Context, pool store.Pool, c store.Case, manager bool, payments []store.PaymentSummary) paymentEligibility {
	if !pool.IsShared || s.ReadContractTx == nil || s.Contracts == nil {
		return paymentEligibility{}
	}
	disburse := manager && c.State == "approved" && c.FundedAt == nil && len(payments) == 0
	repay := (c.State == "active" || c.State == "defaulted") && c.FundedAt != nil
	if !disburse && !repay {
		return paymentEligibility{}
	}
	if disburse {
		if err := fundingReady(ctx, s.db(), c); err != nil {
			return paymentEligibility{}
		}
	}
	if repay {
		funding := 0
		for _, payment := range payments {
			if payment.Kind == "disbursement" {
				funding++
			}
		}
		if funding != 1 {
			return paymentEligibility{}
		}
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
	return paymentEligibility{disburse: disburse, repay: repay, officers: eligible}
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

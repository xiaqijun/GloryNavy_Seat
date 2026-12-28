package loan

import (
	"context"
	"strconv"
	"strings"

	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func depositMemo(id int64) string {
	return "GNV-LOAN-DEPOSIT-" + strconv.FormatInt(id, 10)
}

// A memo for this contribution takes precedence over unlabelled legacy cash.
// Never choose between distinct contracts by snapshot or contract ID order.
func (s *Service) selectDeposit(ctx context.Context, pool store.Pool, c store.Contribution, candidates []Contract) (Contract, error) {
	if len(candidates) == 0 {
		return Contract{}, ErrContract
	}
	officers, err := s.poolOfficers(ctx, pool)
	if err != nil {
		return Contract{}, err
	}
	if len(officers) == 0 {
		return Contract{}, ErrOfficer
	}
	payer := contributionParty(c)
	memo := depositMemo(c.ID)
	titles := make(map[int64]string, len(candidates))
	var named, legacy Contract
	var namedID int64
	var ambiguous bool
	for _, candidate := range candidates {
		if candidate.ID <= 0 {
			continue
		}
		title := strings.TrimSpace(candidate.Title)
		if previous, seen := titles[candidate.ID]; seen && previous != title {
			return Contract{}, ErrContract
		}
		titles[candidate.ID] = title
		if title == memo {
			if namedID != 0 && namedID != candidate.ID {
				return Contract{}, ErrContract
			}
			namedID = candidate.ID
		} else if title != "" {
			continue
		}
		if !eligibleDepositTime(c.CreatedAt, candidate.Completed) {
			continue
		}
		for _, officer := range officers {
			receiver := cashParty{"character", officer.ID}
			if partyEqual(payer, receiver) || !cashMatches(candidate, payer, receiver, c.AmountMinor) {
				continue
			}
			if title == memo {
				named = candidate
			} else {
				ambiguous = ambiguous || legacy.ID != 0 && legacy.ID != candidate.ID
				legacy = candidate
			}
			break
		}
	}
	if named.ID != 0 {
		return named, nil
	}
	if namedID != 0 || ambiguous || legacy.ID == 0 {
		return Contract{}, ErrContract
	}
	return legacy, nil
}

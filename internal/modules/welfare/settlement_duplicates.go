package welfare

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"math/big"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"glorynavy.local/seat/internal/contractamount"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

// The worker may not have published a single payment that is already in
// the ESI cache. Recheck its exact reference and recorded aliases. Eleven
// results may be a truncated lookup, even when all returned rows are void.
func (s *Service) checkSinglePaymentCache(ctx context.Context, tx pgx.Tx, row Case, owner int64) error {
	if s.PaymentContracts == nil || owner <= 0 || row.Reference == "" || row.AccountID == "" || row.CreatedAt.IsZero() {
		return ErrConflict
	}
	rows, _, err := s.casePaymentContracts(ctx, tx, row, owner)
	if err != nil {
		return err
	}
	if len(rows) >= 11 {
		return ErrConflict
	}
	for _, c := range rows {
		if c.ID <= 0 || !cancelledPayment(c) {
			return ErrConflict
		}
	}
	return nil
}

// SettlementSource is an account-scoped, read-only projection of an original
// application. It is not used to recalculate a frozen batch or claim a contract.
type SettlementSource struct {
	ISKMinor  int64
	CreatedAt time.Time
	Conflict  bool
}

type SettlementDuplicateCheck struct {
	State      string                `json:"state"`
	Candidates []SettlementCandidate `json:"candidates"`
	Truncated  bool                  `json:"truncated"`
}

// Deliberately omit payloads, item lists, tokens and unrelated contract metadata.
type SettlementCandidate struct {
	ContractID  int64     `json:"contract_id,string"`
	RecipientID int64     `json:"recipient_id,string"`
	IssuerID    int64     `json:"issuer_id,string"`
	IssuedAt    time.Time `json:"issued_at"`
	Status      string    `json:"status"`
	Title       string    `json:"title"`
	Reward      string    `json:"reward"`
	Match       string    `json:"match"`
}

func sourceHasDelivery(d Detail) bool {
	if d.Delivery != nil {
		return true
	}
	switch d.PaymentStatus {
	case "finished", "awaiting_acceptance", "multiple_contracts", "contract_claimed", "contract_unavailable", "waiting_items", "issuer_unverified", "mismatch":
		return true
	}
	return false
}

func (s *Service) duplicateSources(ctx context.Context, account string, entries []store.SettlementItem) ([]SettlementSource, error) {
	var welfareIDs, exchangeIDs []int64
	for _, entry := range entries {
		switch entry.Source {
		case "welfare":
			welfareIDs = append(welfareIDs, entry.SourceID)
		case "exchange":
			exchangeIDs = append(exchangeIDs, entry.SourceID)
		default:
			return nil, ErrSettlement
		}
	}
	out := make([]SettlementSource, 0, len(entries))
	if len(welfareIDs) > 0 {
		rows, err := store.SettlementSources(ctx, s.Pool, account, welfareIDs)
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			var d Detail
			if err := json.Unmarshal(row.Detail, &d); err != nil {
				return nil, err
			}
			amount := row.Award
			if d.Rewards != nil {
				amount += d.Rewards.ISKMinor
			}
			conflict := sourceHasDelivery(d) || (row.State != "approved" && row.State != "executing" && row.State != "cancel_requested")
			if !conflict && s.PaymentCandidates != nil {
				// A batch can use the main character even when the original
				// payment is addressed to another character on the account.
				err := s.checkSinglePaymentCache(ctx, nil, row, d.CharacterID)
				if err != nil && !errors.Is(err, ErrConflict) {
					return nil, err
				}
				conflict = err != nil
			}
			out = append(out, SettlementSource{amount, row.CreatedAt, conflict})
		}
	}
	if len(exchangeIDs) > 0 {
		if s.ExchangeSettlementSources == nil {
			return out, ErrSettlement
		}
		rows, err := s.ExchangeSettlementSources(ctx, account, exchangeIDs)
		if err != nil || len(rows) != len(exchangeIDs) {
			return out, ErrSettlement
		}
		out = append(out, rows...)
	}
	return out, nil
}

// The game's copy amount is floor(minor/100). A rounded-up reward is a lead
// for the administrator only; the actual settlement matcher remains strict.
func candidateAmount(minor int64, reward string) bool {
	if minor < 100 {
		return false
	}
	if contractamount.Matches(minor, reward) {
		return true
	}
	return minor%100 >= 50 && contractamount.Matches(minor-minor%100+100, reward)
}

func candidateMatch(b store.SettlementBatch, sources []SettlementSource, c eve.DeliveryContract, incomplete *bool) string {
	if candidateAmount(b.ISKMinor, c.Reward) {
		return "total"
	}
	for _, source := range sources {
		if !c.Issued.Before(source.CreatedAt) && candidateAmount(source.ISKMinor, c.Reward) {
			return "partial"
		}
	}
	if b.ISKMinor != 0 || len(b.Items) == 0 {
		return ""
	}
	if !c.ItemsReady {
		*incomplete = true
		return ""
	}
	// Compare the frozen multiset by the same rules as the verifier without
	// inventing a matching title or promoting a lead to delivery evidence.
	if !settlementItemsMatch(b.Items, c.Items) {
		return ""
	}
	return "items"
}

func candidateFromContract(c eve.DeliveryContract, match string) SettlementCandidate {
	reward := c.Reward
	if reward == "" {
		reward = "0"
	}
	return SettlementCandidate{
		ContractID: c.ID, RecipientID: c.AssigneeID, IssuerID: c.IssuerID,
		IssuedAt: c.Issued, Status: c.Status, Title: strings.TrimSpace(c.Title), Reward: reward, Match: match,
	}
}

func candidateEligible(c eve.DeliveryContract, recipient int64, since time.Time) bool {
	if c.ID <= 0 || c.Type != "item_exchange" || c.IssuerID <= 0 || c.IssuerID == recipient || c.AssigneeID != recipient ||
		c.Issued.Before(since) || settlementContractDead(c.Status) || c.AcceptorID != 0 && c.AcceptorID != recipient ||
		c.Status == "finished" && c.AcceptorID != recipient {
		return false
	}
	price, ok := new(big.Rat).SetString(c.Price)
	return ok && price.Sign() == 0
}

// Only the admin detail path performs this check. A failed or truncated scan
// cannot clear an earlier warning. No network refresh or claim is started here.
func (s *Service) settlementDuplicateCheck(ctx context.Context, b store.SettlementBatch, original json.RawMessage, entries []store.SettlementItem) *SettlementDuplicateCheck {
	if b.SettlementReference == "" || b.AccountID == "" || b.State == "completed" {
		return nil
	}
	result := &SettlementDuplicateCheck{State: "incomplete", Candidates: []SettlementCandidate{}}
	if len(entries) == 0 || len(entries) != b.TotalCount || b.CompletedCount > 0 {
		result.State = "source_conflict"
		return result
	}
	sources, sourceErr := s.duplicateSources(ctx, b.AccountID, entries)
	incomplete := sourceErr != nil
	since := b.CreatedAt
	amounts := []int64{b.ISKMinor}
	for _, src := range sources {
		if src.Conflict {
			result.State = "source_conflict"
			return result
		}
		if src.CreatedAt.Before(since) {
			since = src.CreatedAt
		}
		if src.ISKMinor >= 100 && !slices.Contains(amounts, src.ISKMinor) {
			amounts = append(amounts, src.ISKMinor)
		}
	}
	var recipients, created []int64
	if s.PaymentCandidates == nil || s.PaymentContracts == nil || s.PaymentSync == nil || s.MainCharacterID == nil ||
		json.Unmarshal(b.RecipientIDs, &recipients) != nil || len(recipients) != 1 || recipients[0] <= 0 {
		return result
	}
	if json.Unmarshal(original, &created) == nil && len(created) == 1 && created[0] > 0 && created[0] != recipients[0] {
		recipients = append(recipients, created[0])
	}
	// A site administrator can read other accounts' personal contracts. This
	// check is narrower: every recipient must still belong to this batch owner.
	if s.PaymentBindings == nil {
		return result
	}
	owners, err := s.PaymentBindings(ctx, nil, recipients)
	if err != nil {
		return result
	}
	aliases, err := store.SettlementReferenceAliases(ctx, s.Pool, b.ID, b.SettlementReference)
	if err != nil {
		incomplete = true
	}
	refs := append([]string{b.SettlementReference}, aliases...)
	found := make(map[int64]SettlementCandidate)
	for _, recipient := range recipients {
		if owners[recipient] != b.AccountID {
			incomplete = true
			continue
		}
		health, err := s.PaymentSync(ctx, b.AccountID, recipient, b.CreatedAt)
		if err != nil || health != eve.ContractSyncReady {
			incomplete = true
		}
		if err != nil || health == eve.ContractSyncReauthorize {
			continue
		}
		// Exact references are queried separately and first, so a long list of
		// equal rewards cannot hide a just-issued or mismatched contract.
		for _, ref := range refs {
			rows, err := s.PaymentContracts(ctx, nil, b.AccountID, recipient, ref, b.CreatedAt)
			if err != nil {
				incomplete = true
				continue
			}
			if len(rows) >= 11 {
				result.Truncated = true
			}
			for _, c := range rows {
				if settlementContractDead(c.Status) || !settlementContractTitleMatches(c.Title, ref) {
					continue
				}
				if c.ID <= 0 || c.AssigneeID != recipient || c.IssuerID <= 0 || c.Issued.IsZero() {
					result.State = "source_conflict"
					return result
				}
				found[c.ID] = candidateFromContract(c, "reference")
			}
		}
		rows, more, err := s.PaymentCandidates(ctx, b.AccountID, recipient, since, amounts)
		if err != nil {
			incomplete = true
			continue
		}
		result.Truncated = result.Truncated || more
		for _, c := range rows {
			if _, seen := found[c.ID]; seen || !candidateEligible(c, recipient, since) {
				continue
			}
			match := candidateMatch(b, sources, c, &incomplete)
			if match != "" {
				found[c.ID] = candidateFromContract(c, match)
			}
		}
	}
	for _, candidate := range found {
		result.Candidates = append(result.Candidates, candidate)
	}
	slices.SortFunc(result.Candidates, func(a, b SettlementCandidate) int {
		if (a.Match == "reference") != (b.Match == "reference") {
			if a.Match == "reference" {
				return -1
			}
			return 1
		}
		if d := b.IssuedAt.Compare(a.IssuedAt); d != 0 {
			return d
		}
		return cmp.Compare(b.ContractID, a.ContractID)
	})
	const maxDisplayed = 5
	if len(result.Candidates) > maxDisplayed {
		result.Truncated = true
		result.Candidates = result.Candidates[:maxDisplayed]
	}
	if !incomplete && !result.Truncated {
		result.State = "clear"
		if len(result.Candidates) > 0 {
			result.State = "suspected"
		}
	}
	return result
}

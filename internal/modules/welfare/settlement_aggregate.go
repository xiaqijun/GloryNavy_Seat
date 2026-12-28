package welfare

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/contractamount"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/fittings"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

// SettlementItemSummary is the frozen item multiset that the administrator
// can copy into one in-game contract. Type IDs remain authoritative; Name is
// a frozen display field and never participates in contract matching.
type SettlementItemSummary struct {
	TypeID   int64  `json:"type_id,string"`
	Quantity int64  `json:"quantity,string"`
	Name     string `json:"name,omitempty"`
}

const eveContractTitleLimit = 50

func settlementContractTitleMatches(title, reference string) bool {
	title = strings.TrimSpace(title)
	if title == reference {
		return true
	}
	return len(reference) > eveContractTitleLimit && title == reference[:eveContractTitleLimit]
}

func settlementContractDead(status string) bool {
	return cancelledPayment(eve.DeliveryContract{Status: status})
}

func settlementContractMatches(b store.SettlementBatch, c eve.DeliveryContract, recipientIDs []int64) bool {
	price, priceOK := new(big.Rat).SetString(c.Price)
	if c.Type != "item_exchange" || !settlementContractTitleMatches(c.Title, b.SettlementReference) || c.IssuerID <= 0 || !c.ItemsReady || !priceOK || price.Sign() != 0 {
		return false
	}
	allowed := false
	for _, id := range recipientIDs {
		if c.AssigneeID == id {
			allowed = true
			break
		}
	}
	if !allowed || c.AcceptorID != 0 && c.AcceptorID != c.AssigneeID {
		return false
	}
	if b.ISKMinor > 0 && !contractamount.Matches(b.ISKMinor, c.Reward) {
		return false
	}
	if b.ISKMinor == 0 {
		reward, ok := new(big.Rat).SetString(c.Reward)
		if c.Reward != "" && (!ok || reward.Sign() != 0) {
			return false
		}
	}
	return settlementItemsMatch(b.Items, c.Items)
}

func settlementItemsMatch(snapshot json.RawMessage, items []eve.DeliveryItem) bool {
	var want []SettlementItemSummary
	if len(snapshot) > 0 && json.Unmarshal(snapshot, &want) != nil {
		return false
	}
	counts := map[int64]int64{}
	for _, item := range items {
		if !item.Included || item.TypeID <= 0 || item.Quantity <= 0 || item.RawQuantity != nil && *item.RawQuantity == -2 {
			return false
		}
		counts[item.TypeID] += item.Quantity
	}
	if len(counts) != len(want) {
		return false
	}
	for _, item := range want {
		if counts[item.TypeID] != item.Quantity {
			return false
		}
	}
	return true
}

const settlementIssuerHold = "原合同发放方权限待复核"
const settlementStatusHold = "原合同状态待复核"

// Only a previously verified contract gets this progress marker. A first
// observation with an unverified issuer must never pin a recipient.
func settlementAwaitingIssuer(b store.SettlementBatch) bool {
	return settlementHasHold(b, settlementIssuerHold)
}

func settlementHasHold(b store.SettlementBatch, reason string) bool {
	if b.TotalCount <= 0 || len(b.Entries) != b.TotalCount {
		return false
	}
	for _, row := range b.Entries {
		if row.State != "pending" || row.LastError != reason {
			return false
		}
	}
	return true
}

// The selected character at creation is only a candidate. Pin the recipient
// after verification, never from a mismatch or a cancelled contract. Legacy
// multi-character snapshots still follow the account's current main.
func frozenSettlementRecipient(b store.SettlementBatch) int64 {
	if b.AccountID == "" || b.SettlementReference == "" || b.ContractID == nil || *b.ContractID <= 0 ||
		b.ContractRecipientID == nil || *b.ContractRecipientID <= 0 ||
		(b.State != "completed" && b.DeliveryStatus != store.SettlementAwaitingAcceptance && b.DeliveryStatus != "multiple_contracts" &&
			!settlementAwaitingIssuer(b) && !settlementHasHold(b, settlementStatusHold)) {
		return 0
	}
	var ids []int64
	if json.Unmarshal(b.RecipientIDs, &ids) != nil || len(ids) != 1 || ids[0] <= 0 {
		return 0
	}
	return *b.ContractRecipientID
}

func (s *Service) settlementRecipients(ctx context.Context, b store.SettlementBatch) ([]int64, error) {
	if id := frozenSettlementRecipient(b); id != 0 {
		return []int64{id}, nil
	}
	if s.MainCharacterID == nil || b.AccountID == "" {
		return nil, ErrSettlementUnsupported
	}
	mainID, err := s.MainCharacterID(ctx, b.AccountID)
	if err != nil {
		return nil, err
	}
	if mainID <= 0 {
		return nil, ErrSettlementUnsupported
	}
	return []int64{mainID}, nil
}

// A retired row can release a verified contract only if it identifies that
// exact payment. Callers already restrict the title to this batch's references.
func retiresPinnedSettlement(b store.SettlementBatch, recipient int64, c eve.DeliveryContract) bool {
	return recipient != 0 && b.ContractID != nil && c.ID == *b.ContractID &&
		c.AssigneeID == recipient && !c.Issued.Before(b.CreatedAt) && settlementContractDead(c.Status)
}

func (s *Service) processAggregateSettlement(ctx context.Context, b store.SettlementBatch, items []store.SettlementItem) (bool, error) {
	if b.SettlementReference == "" {
		return false, nil
	}
	b.DeliveryStatus = store.SettlementDeliveryStatus(b.TotalCount, items)
	b.Entries = items
	recipientIDs, err := s.settlementRecipients(ctx, b)
	if err != nil {
		return true, err
	}
	if s.PaymentContracts == nil || s.ClaimDelivery == nil || s.PaymentBindings == nil || s.SettlementCompleteTx == nil || s.ExchangeSettlementCompleteTx == nil {
		return true, ErrSettlement
	}
	aliases, err := store.SettlementReferenceAliases(ctx, s.Pool, b.ID, b.SettlementReference)
	if err != nil {
		return true, err
	}
	references := append([]string{b.SettlementReference}, aliases...)
	pinned := frozenSettlementRecipient(b)
	// Ambiguous scans may retain a verified ID, never select a candidate.
	var prior *eve.DeliveryContract
	if pinned != 0 {
		bound, err := s.settlementRecipientBound(ctx, b.AccountID, pinned)
		if err != nil {
			return true, err
		}
		if !bound {
			return true, s.reconcileIssuedSettlement(ctx, b, items, pinned, references)
		}
		prior = &eve.DeliveryContract{ID: *b.ContractID, AssigneeID: pinned}
	}
	contracts := map[int64]eve.DeliveryContract{}
	var retired *eve.DeliveryContract
	for _, recipient := range recipientIDs {
		for _, reference := range references {
			rows, err := s.PaymentContracts(ctx, nil, b.AccountID, recipient, reference, b.CreatedAt)
			if err != nil {
				// A failed cache read invalidates an earlier empty search. Never
				// clear observed evidence, including a duplicate without an ID.
				if b.ContractID == nil && (b.StartedAt == nil || b.DeliveryStatus == "waiting_contract") {
					return true, errors.Join(err, s.recordSettlementProgress(ctx, b, nil, store.SettlementSyncError))
				}
				return true, err
			}
			if len(rows) >= 11 {
				// The contract cache caps each title lookup at eleven rows.
				// Even deleted rows may hide another live contract past that cap.
				return true, s.recordSettlementProgress(ctx, b, prior, store.SettlementMultipleError)
			}
			for _, c := range rows {
				if !settlementContractTitleMatches(c.Title, reference) {
					continue
				}
				if settlementContractDead(c.Status) {
					if pinned != 0 && !retiresPinnedSettlement(b, pinned, c) {
						continue
					}
					if c.AssigneeID == recipient && (retired == nil || c.Issued.After(retired.Issued) || c.Issued.Equal(retired.Issued) && c.ID > retired.ID) {
						copy := c
						retired = &copy
					}
					continue
				}
				contracts[c.ID] = c
			}
		}
	}
	if pinned != 0 {
		original, found := contracts[*b.ContractID]
		if found && retired != nil {
			return true, ErrConflict
		}
		if retired == nil && len(contracts) <= 1 && (!found || original.AssigneeID != pinned) {
			// A cache gap or a different contract cannot undo a verified
			// assignment. Keep the last receipt and the current retry lease.
			return true, nil
		}
	}
	if len(contracts) == 0 {
		if retired != nil {
			return true, s.recordSettlementProgress(ctx, b, retired, settlementDeadMessage(retired.Status))
		}
		// Only an empty search needs sync diagnostics. A matched contract always
		// follows the existing verifier, even if synchronization later stalls.
		progress := s.missingSettlementContract(ctx, b, recipientIDs[0])
		return true, s.recordSettlementProgress(ctx, b, nil, progress)
	}
	if len(contracts) != 1 {
		return true, s.recordSettlementProgress(ctx, b, prior, store.SettlementMultipleError)
	}
	var contract eve.DeliveryContract
	for _, c := range contracts {
		contract = c
	}
	if !settlementMatchesAnyReference(b, contract, recipientIDs, references) ||
		(contract.Status == "finished" && contract.AcceptorID != contract.AssigneeID) {
		return true, s.recordSettlementProgress(ctx, b, &contract, store.SettlementMismatchError)
	}
	bindings, err := s.PaymentBindings(ctx, nil, []int64{contract.IssuerID})
	if err != nil {
		return true, err
	}
	issuer := bindings[contract.IssuerID]
	if issuer == "" || issuer == b.AccountID || s.admin(ctx, issuer) != nil {
		if pinned != 0 && contract.ID == *b.ContractID {
			return true, s.recordSettlementProgress(ctx, b, prior, settlementIssuerHold)
		}
		if issuer == "" {
			return true, s.recordSettlementProgress(ctx, b, &contract, "发放方身份尚未同步")
		}
		return true, s.recordSettlementProgress(ctx, b, &contract, "发放方不是本站管理员")
	}
	if contract.Status == "outstanding" {
		return true, s.recordSettlementProgress(ctx, b, &contract, store.SettlementAwaitingAcceptanceError)
	}
	if contract.Status != "finished" {
		// A failed, reversed or unknown status is neither an invitation to
		// accept the contract nor evidence that issuing another one is safe.
		return true, s.recordSettlementProgress(ctx, b, &contract, settlementStatusHold)
	}
	completedAt, err := time.Parse(time.RFC3339, contract.Completed)
	if err != nil || completedAt.Before(contract.Issued) || completedAt.After(time.Now().Add(time.Minute)) {
		return true, s.recordSettlementProgress(ctx, b, &contract, "合同完成时间尚未同步")
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return true, err
	}
	defer tx.Rollback(context.Background())
	verified, err := s.lockedSettlementContract(ctx, tx, b, references, contract, issuer)
	if err != nil {
		return true, err
	}
	return true, s.finishAggregateSettlement(ctx, tx, b, items, verified, issuer)
}

// The first scan only determines which identities to lock. Recheck every
// title, including repaired aliases, after fencing both character bindings.
func (s *Service) lockedSettlementContract(ctx context.Context, tx pgx.Tx, b store.SettlementBatch, references []string, preview eve.DeliveryContract, issuer string) (eve.DeliveryContract, error) {
	var verified eve.DeliveryContract
	owners, err := s.PaymentBindings(ctx, tx, []int64{preview.AssigneeID, preview.IssuerID})
	if err != nil {
		return verified, err
	}
	if owners[preview.AssigneeID] != b.AccountID || owners[preview.IssuerID] != issuer {
		return verified, ErrConflict
	}
	pinned := frozenSettlementRecipient(b)
	needRetirement := pinned != 0 && preview.ID != *b.ContractID
	for _, ref := range references {
		rows, err := s.PaymentContracts(ctx, tx, b.AccountID, preview.AssigneeID, ref, b.CreatedAt)
		if err != nil {
			return eve.DeliveryContract{}, err
		}
		if len(rows) >= 11 {
			return eve.DeliveryContract{}, ErrConflict
		}
		for _, c := range rows {
			if !settlementContractTitleMatches(c.Title, ref) {
				continue
			}
			if settlementContractDead(c.Status) {
				if needRetirement && retiresPinnedSettlement(b, pinned, c) {
					needRetirement = false
				}
				continue
			}
			if c.ID != preview.ID || c.ContentToken == "" || c.ContentToken != preview.ContentToken ||
				c.IssuerID != preview.IssuerID || c.Status != "finished" || c.AcceptorID != preview.AssigneeID ||
				c.Completed != preview.Completed || !c.Issued.Equal(preview.Issued) || c.Issued.Before(b.CreatedAt) ||
				!settlementMatchesAnyReference(b, c, []int64{preview.AssigneeID}, references) {
				return eve.DeliveryContract{}, ErrConflict
			}
			verified = c
		}
	}
	if verified.ID <= 0 || needRetirement {
		return eve.DeliveryContract{}, ErrConflict
	}
	return verified, nil
}

type SettlementReward struct {
	ISKMinor     int64                   `json:"isk_minor"`
	Items        []SettlementItemSummary `json:"items"`
	RecipientID  int64                   `json:"recipient_id,string,omitempty"`
	RecipientIDs []int64                 `json:"recipient_ids"`
	AccountID    string                  `json:"account_id"`
}

var ErrSettlementUnsupported = errors.New("settlement contains a reward that cannot be merged")

func addSettlementItem(counts map[int64]int64, id, quantity int64) error {
	if id <= 0 || quantity <= 0 || quantity > 1000000000 || counts[id] > 1000000000-quantity {
		return ErrInvalid
	}
	counts[id] += quantity
	return nil
}

func mergeSettlementReward(dst *SettlementReward, src SettlementReward) error {
	if src.ISKMinor < 0 || src.ISKMinor > 100000000000000 || dst.ISKMinor > 100000000000000-src.ISKMinor {
		return ErrInvalid
	}
	dst.ISKMinor += src.ISKMinor
	counts := map[int64]int64{}
	names := map[int64]string{}
	for _, item := range dst.Items {
		counts[item.TypeID] = item.Quantity
		names[item.TypeID] = item.Name
	}
	for _, item := range src.Items {
		if err := addSettlementItem(counts, item.TypeID, item.Quantity); err != nil {
			return err
		}
		if names[item.TypeID] == "" && item.Name != "" {
			names[item.TypeID] = item.Name
		}
	}
	dst.Items = dst.Items[:0]
	for id, quantity := range counts {
		dst.Items = append(dst.Items, SettlementItemSummary{TypeID: id, Quantity: quantity, Name: names[id]})
	}
	sort.Slice(dst.Items, func(i, j int) bool { return dst.Items[i].TypeID < dst.Items[j].TypeID })
	return nil
}

func welfareSettlementReward(row Case) (SettlementReward, error) {
	var detail Detail
	if err := json.Unmarshal(row.Detail, &detail); err != nil {
		return SettlementReward{}, err
	}
	out := SettlementReward{ISKMinor: row.Award, RecipientID: detail.CharacterID, RecipientIDs: []int64{detail.CharacterID}, AccountID: row.AccountID, Items: []SettlementItemSummary{}}
	if detail.Rewards != nil {
		if detail.Rewards.Coins != 0 {
			return SettlementReward{}, ErrSettlementUnsupported
		}
		out.ISKMinor += detail.Rewards.ISKMinor
		for _, item := range detail.Rewards.Items {
			out.Items = append(out.Items, SettlementItemSummary{TypeID: item.ID, Quantity: item.Quantity, Name: item.Name})
		}
		for _, fitting := range detail.Rewards.Fittings {
			var fit fittings.Fit
			if len(fitting.Fit) == 0 || json.Unmarshal(fitting.Fit, &fit) != nil || fit.ShipTypeID <= 0 {
				return SettlementReward{}, ErrSettlementUnsupported
			}
			out.Items = append(out.Items, SettlementItemSummary{TypeID: fit.ShipTypeID, Quantity: fitting.Quantity})
			for _, item := range fit.Items {
				out.Items = append(out.Items, SettlementItemSummary{TypeID: item.TypeID, Quantity: item.Quantity * fitting.Quantity})
			}
		}
	}
	if out.ISKMinor < 0 || (out.ISKMinor > 0 && out.ISKMinor < 100) {
		return SettlementReward{}, ErrInvalid
	}
	return out, nil
}

func (s *Service) settlementSummary(ctx context.Context, items []SettlementInputItem) (string, SettlementReward, error) {
	account := ""
	out := SettlementReward{Items: []SettlementItemSummary{}}
	for _, item := range items {
		var part SettlementReward
		var err error
		if item.Source == "welfare" {
			row, e := store.Read(ctx, s.Pool, item.ID)
			if e != nil {
				return "", SettlementReward{}, e
			}
			part, err = welfareSettlementReward(row)
		} else {
			if s.ExchangeSettlementReward == nil {
				return "", SettlementReward{}, ErrSettlement
			}
			part, err = s.ExchangeSettlementReward(ctx, item.ID)
		}
		if err != nil {
			return "", SettlementReward{}, err
		}
		if account == "" {
			account = part.AccountID
		} else if part.AccountID != account {
			return "", SettlementReward{}, ErrSettlementGroup
		}
		if part.RecipientID <= 0 {
			return "", SettlementReward{}, ErrSettlementUnsupported
		}
		if err := mergeSettlementReward(&out, part); err != nil {
			return "", SettlementReward{}, err
		}
		out.RecipientID = part.RecipientID
		out.RecipientIDs = append(out.RecipientIDs, part.RecipientIDs...)
	}
	if account == "" || out.RecipientID <= 0 || s.MainCharacterID == nil {
		return "", SettlementReward{}, ErrSettlementUnsupported
	}
	mainID, err := s.MainCharacterID(ctx, account)
	if err != nil {
		return "", SettlementReward{}, err
	}
	if mainID <= 0 {
		return "", SettlementReward{}, ErrSettlementUnsupported
	}
	out.AccountID = account
	out.RecipientID = mainID
	out.RecipientIDs = []int64{mainID}
	return account, out, nil
}

func settlementReference(ctx context.Context, db store.DB) (string, error) {
	var value string
	if err := db.QueryRow(ctx, `SELECT gn_settlement_reference('BATCH', now())`).Scan(&value); err != nil {
		return "", err
	}
	if value == "" {
		return "", fmt.Errorf("empty settlement reference")
	}
	return value, nil
}

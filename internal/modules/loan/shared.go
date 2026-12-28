package loan

import (
	"context"
	"encoding/json"
	"errors"
	"math/big"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

// Contributions and guarantees use whole ISK. Bound values also
// stay inside the frontend's exact integer range.
func validCash(amount int64) bool { return amount > 0 && amount%100 == 0 && amount <= 9007199254740900 }

// Repayments include fixed interest rounded to 0.01 ISK. Contributions retain
// their separate whole-ISK validation.
func validLoanPaymentAmount(amount int64) bool { return amount > 0 && amount <= 9007199254740900 }

type ContributionInput struct {
	LenderKind        string `json:"lender_kind"`
	SourceCharacterID int64  `json:"source_character_id"`
	CorporationID     int64  `json:"corporation_id"`
	AmountMinor       int64  `json:"amount_minor"`
}
type DepositInput struct {
	Version         int64  `json:"version"`
	ContractKind    string `json:"contract_kind"`
	ContractOwnerID int64  `json:"contract_owner_id"`
	ContractID      int64  `json:"contract_id"`
}
type cashParty struct {
	kind string
	id   int64
}

func partyEqual(a, b cashParty) bool { return a.kind == b.kind && a.id > 0 && a.id == b.id }
func exactAmount(value string, amount int64) bool {
	n, ok := new(big.Rat).SetString(value)
	return ok && n.Cmp(big.NewRat(amount, 100)) == 0
}

// A price is paid to the issuer; a reward is paid by the issuer. An assignee
// alone is not evidence of receipt. New pool entries require complete cash-only
// snapshots and a completed acceptor, with exactly one nonzero cash direction.
func cashMatches(c Contract, payer, receiver cashParty, amount int64) bool {
	if !validLoanPaymentAmount(amount) || c.Type != "item_exchange" || c.Status != "finished" || c.Completed == "" || !c.ItemsReady {
		return false
	}
	var items []json.RawMessage
	if json.Unmarshal(c.Items, &items) != nil || items == nil || len(items) != 0 {
		return false
	}
	issuer := cashParty{"character", c.IssuerID}
	if c.ForCorporation {
		issuer = cashParty{"corporation", c.IssuerCorporationID}
	}
	if exactAmount(c.Reward, amount) && exactAmount(c.Price, 0) {
		return partyEqual(issuer, payer) && c.AcceptorID == receiver.id && c.AcceptorID > 0
	}
	if exactAmount(c.Price, amount) && exactAmount(c.Reward, 0) {
		return partyEqual(issuer, receiver) && c.AcceptorID == payer.id && c.AcceptorID > 0
	}
	return false
}
func contributionParty(c store.Contribution) cashParty {
	if c.LenderKind == "corporation" && c.CorporationID != nil {
		return cashParty{"corporation", *c.CorporationID}
	}
	return cashParty{"character", c.SourceCharacterID}
}
func (s *Service) ownsCharacter(ctx context.Context, actor string, id int64) (bool, error) {
	if s.Characters == nil {
		return false, ErrRule
	}
	chars, e := s.Characters(ctx, actor)
	if e != nil {
		return false, e
	}
	for _, ch := range chars {
		if ch.ID == id {
			return true, nil
		}
	}
	return false, nil
}

// AddAdminFunding records capital supplied directly by a site administrator.
// It is a ledger entry by design, so no EVE contract is created or claimed.
func (s *Service) AddAdminFunding(ctx context.Context, actor string, poolID, amountMinor int64) (store.PoolSummary, error) {
	if poolID <= 0 || !validCash(amountMinor) || s.IsAdministrator == nil {
		return store.PoolSummary{}, ErrInvalid
	}
	admin, err := s.IsAdministrator(ctx, actor)
	if err != nil {
		return store.PoolSummary{}, err
	}
	if !admin {
		return store.PoolSummary{}, ErrForbidden
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return store.PoolSummary{}, err
	}
	defer tx.Rollback(ctx)
	if err = s.guardAccounts(ctx, tx, actor); err != nil {
		return store.PoolSummary{}, err
	}
	p, err := store.SharedPool(ctx, tx, true)
	if err != nil {
		return store.PoolSummary{}, err
	}
	if p.ID != poolID || p.State != "open" {
		return store.PoolSummary{}, ErrConflict
	}
	if err = store.PoolLedger(ctx, tx, p.ID, 0, 0, amountMinor, "admin_deposit", actor); err != nil {
		return store.PoolSummary{}, err
	}
	if err = store.Audit(ctx, tx, 0, actor, "admin_funding_added", nil, map[string]any{"pool_id": p.ID, "amount_minor": amountMinor}); err != nil {
		return store.PoolSummary{}, err
	}
	summary, err := store.Summary(ctx, tx, p.ID)
	if err != nil {
		return store.PoolSummary{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return store.PoolSummary{}, err
	}
	return summary, nil
}
func (s *Service) guardAccounts(ctx context.Context, tx pgx.Tx, ids ...string) error {
	if s.LockAccounts == nil {
		return ErrRule
	}
	return s.LockAccounts(ctx, tx, ids)
}
func (s *Service) Contributions(ctx context.Context, actor string) ([]store.Contribution, error) {
	admin := false
	var e error
	if s.IsAdministrator != nil {
		admin, e = s.IsAdministrator(ctx, actor)
		if e != nil {
			return nil, e
		}
	}
	items, err := store.Contributions(ctx, s.db(), actor, admin)
	if err != nil {
		return nil, err
	}
	// Contract snapshots are already synchronized by the EVE module. Reading
	// contributions also advances pending deposits without requiring a UI action.
	if !admin && s.Contracts != nil {
		for i, item := range items {
			if item.State != "pending" {
				continue
			}
			if updated, verifyErr := s.AutoVerifyContribution(ctx, actor, item.ID, item.Version); verifyErr == nil {
				items[i] = updated
			}
		}
	}
	return s.decorateContributions(ctx, items), nil
}

func (s *Service) decorateContributions(ctx context.Context, items []store.Contribution) []store.Contribution {
	if len(items) == 0 || s.CharacterNames == nil {
		return items
	}
	ids := make([]int64, 0, len(items))
	seen := make(map[int64]struct{}, len(items))
	for _, item := range items {
		if item.SourceCharacterID > 0 {
			if _, ok := seen[item.SourceCharacterID]; !ok {
				seen[item.SourceCharacterID] = struct{}{}
				ids = append(ids, item.SourceCharacterID)
			}
		}
	}
	names, err := s.CharacterNames(ctx, ids)
	if err != nil {
		return items
	}
	for i := range items {
		if name := strings.TrimSpace(names[items[i].SourceCharacterID]); name != "" {
			items[i].SourceCharacterName = name
		}
	}
	return items
}
func (s *Service) canContribute(ctx context.Context, actor string, c store.Contribution) error {
	if actor != c.AccountID {
		if s.IsAdministrator == nil {
			return ErrForbidden
		}
		ok, e := s.IsAdministrator(ctx, actor)
		if e != nil || !ok {
			return ErrForbidden
		}
	}
	// Administrative read access does not delegate the corporation's funding write.
	if c.LenderKind == "corporation" {
		if c.CorporationID == nil || s.CanManagePool == nil {
			return ErrForbidden
		}
		ok, e := s.CanManagePool(ctx, actor, "corporation", *c.CorporationID)
		if e != nil || !ok {
			return ErrForbidden
		}
	}
	ok, e := s.ownsCharacter(ctx, c.AccountID, c.SourceCharacterID)
	if e != nil {
		return e
	}
	if !ok {
		return ErrForbidden
	}
	return nil
}
func (s *Service) AddContribution(ctx context.Context, actor string, in ContributionInput) (store.Contribution, error) {
	if !validCash(in.AmountMinor) || in.SourceCharacterID <= 0 || in.LenderKind != "personal" && in.LenderKind != "corporation" || in.LenderKind == "personal" && in.CorporationID != 0 || in.LenderKind == "corporation" && in.CorporationID <= 0 {
		return store.Contribution{}, ErrInvalid
	}
	c := store.Contribution{AccountID: actor, LenderKind: in.LenderKind, SourceCharacterID: in.SourceCharacterID}
	if in.CorporationID > 0 {
		c.CorporationID = &in.CorporationID
	}
	if e := s.canContribute(ctx, actor, c); e != nil {
		return c, e
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return c, e
	}
	defer tx.Rollback(ctx)
	if e = s.guardAccounts(ctx, tx, actor); e != nil {
		return c, e
	}
	p, e := store.SharedPool(ctx, tx, true)
	if errors.Is(e, pgx.ErrNoRows) {
		return c, ErrRule
	}
	if e != nil {
		return c, e
	}
	if p.State != "open" {
		return c, ErrRule
	}
	c, e = store.AddContribution(ctx, tx, p.ID, actor, in.LenderKind, in.SourceCharacterID, in.CorporationID, in.AmountMinor)
	if e != nil {
		return c, e
	}
	if e = store.Audit(ctx, tx, 0, actor, "contribution_submitted", nil, c); e != nil {
		return c, e
	}
	return c, tx.Commit(ctx)
}
func (s *Service) CancelContribution(ctx context.Context, actor string, id int64, version int64) (store.Contribution, error) {
	if id <= 0 || version <= 0 {
		return store.Contribution{}, ErrInvalid
	}
	c, e := store.ContributionByID(ctx, s.db(), id)
	if e != nil {
		return c, e
	}
	if c.AccountID != actor {
		return c, ErrForbidden
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return c, e
	}
	defer tx.Rollback(ctx)
	if e = s.guardAccounts(ctx, tx, actor); e != nil {
		return c, e
	}
	if _, e = store.SharedPool(ctx, tx, true); e != nil {
		return c, e
	}
	out, e := store.CancelContribution(ctx, tx, id, version)
	if errors.Is(e, pgx.ErrNoRows) {
		return c, ErrConflict
	}
	if e != nil {
		return c, e
	}
	if e = store.Audit(ctx, tx, 0, actor, "contribution_cancelled", c, out); e != nil {
		return c, e
	}
	return out, tx.Commit(ctx)
}
func (s *Service) VerifyContribution(ctx context.Context, actor string, id int64, in DepositInput) (store.Contribution, error) {
	return s.verifyContributionContract(ctx, actor, id, in, nil)
}

func (s *Service) verifyContributionContract(ctx context.Context, actor string, id int64, in DepositInput, candidate *Contract) (store.Contribution, error) {
	if id <= 0 || in.Version <= 0 || in.ContractID <= 0 || in.ContractOwnerID <= 0 || in.ContractKind != "character" && in.ContractKind != "corporation" || s.Contracts == nil || s.ReadContractTx == nil {
		return store.Contribution{}, ErrInvalid
	}
	c, e := store.ContributionByID(ctx, s.db(), id)
	if e != nil {
		return c, e
	}
	if e = s.canContribute(ctx, actor, c); e != nil {
		return c, e
	}
	p, e := store.SharedPool(ctx, s.db(), false)
	if e != nil {
		return c, e
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return c, e
	}
	defer tx.Rollback(ctx)
	if e = s.lockOfficerAccounts(ctx, tx, p, actor, c.AccountID); e != nil {
		return c, e
	}
	p, e = store.SharedPool(ctx, tx, true)
	if e != nil {
		return c, e
	}
	c, e = store.ContributionByID(ctx, tx, id)
	if e != nil {
		return c, e
	}
	if c.State != "pending" || c.Version != in.Version || c.PoolID != p.ID {
		return c, ErrConflict
	}
	if candidate != nil {
		// Another synced payment or application can appear after discovery.
		rows, err := s.FindCashTx(ctx, tx, actor, time.Now().UTC().Add(-14*24*time.Hour))
		if err != nil {
			return c, err
		}
		match, err := s.selectDeposit(ctx, p, c, rows)
		if err != nil {
			return c, err
		}
		if match.ID != candidate.ID || match.Title != candidate.Title {
			return c, ErrContract
		}
	}
	contract, e := s.ReadContractTx(ctx, tx, actor, in.ContractKind, in.ContractOwnerID, in.ContractID)
	if e != nil {
		return c, e
	}
	if contract.ID != in.ContractID || contract.OwnerKind != in.ContractKind || contract.OwnerID != in.ContractOwnerID {
		return c, ErrContract
	}
	title := strings.TrimSpace(contract.Title)
	if title != "" && title != depositMemo(c.ID) {
		return c, ErrContract
	}
	if candidate != nil {
		if contract.Title != candidate.Title || !eligibleDepositTime(c.CreatedAt, contract.Completed) {
			return c, ErrContract
		}
		if title == "" {
			conflict, err := store.HasDepositConflict(ctx, tx, c)
			if err != nil {
				return c, err
			}
			if conflict {
				return c, ErrContract
			}
		}
	}
	officer, e := s.cashOfficer(ctx, p, contract, contributionParty(c), c.AmountMinor, false)
	if e != nil {
		return c, e
	}
	if c.LenderKind == "personal" && (officer.AccountID == "" || officer.AccountID == c.AccountID) {
		return c, ErrContract
	}
	if e = s.guardOfficer(ctx, tx, p, officer.ID); e != nil {
		return c, e
	}
	if e = s.Contracts.Claim(ctx, tx, contract.ID, "loan_deposit", c.ID); e != nil {
		return c, ErrConflict
	}
	evidence, _ := json.Marshal(contract)
	out, e := store.FundContribution(ctx, tx, id, in.Version, in.ContractKind, in.ContractOwnerID, in.ContractID, evidence)
	if e != nil {
		return c, e
	}
	if e = store.PoolLedger(ctx, tx, p.ID, c.ID, 0, c.AmountMinor, "deposit", actor); e != nil {
		return c, e
	}
	if e = store.Audit(ctx, tx, 0, actor, "contribution_funded", c, out); e != nil {
		return c, e
	}
	return out, tx.Commit(ctx)
}

// A recently refreshed ESI snapshot can contain a much older payment.
func eligibleDepositTime(created time.Time, completed string) bool {
	when, err := time.Parse(time.RFC3339Nano, completed)
	return err == nil && !created.IsZero() && !when.Before(created) && !when.After(time.Now())
}

// AutoVerifyContribution searches the current account's recent synchronised
// finished contracts, selects an exact cash-only match, and sends it through
// the same transactional verifier used by manual verification.
func (s *Service) AutoVerifyContribution(ctx context.Context, actor string, id, version int64) (store.Contribution, error) {
	if id <= 0 || version <= 0 || s.Contracts == nil || s.FindCashTx == nil {
		return store.Contribution{}, ErrInvalid
	}
	c, err := store.ContributionByID(ctx, s.db(), id)
	if err != nil {
		return c, err
	}
	if c.Version != version || c.State != "pending" {
		return c, ErrConflict
	}
	if err = s.canContribute(ctx, actor, c); err != nil {
		return c, err
	}
	p, err := store.SharedPool(ctx, s.db(), false)
	if err != nil {
		return c, err
	}
	candidates, err := s.Contracts.FindCash(ctx, actor, time.Now().UTC().Add(-14*24*time.Hour))
	if err != nil {
		return c, err
	}
	match, err := s.selectDeposit(ctx, p, c, candidates)
	if err != nil {
		return c, err
	}
	return s.verifyContributionContract(ctx, actor, id, DepositInput{Version: version, ContractKind: match.OwnerKind, ContractOwnerID: match.OwnerID, ContractID: match.ID}, &match)
}

func checkPaymentContract(ctx context.Context, tx pgx.Tx, c store.Case, kind string, contract Contract) error {
	// Deposits and repayments can have identical amounts, parties and direction.
	if strings.HasPrefix(strings.ToUpper(strings.TrimSpace(contract.Title)), "GNV-LOAN-DEPOSIT-") {
		return ErrContract
	}
	// A delivery claim is idempotent for the same loan. It cannot, by itself,
	// distinguish a second attempt to credit the same partial repayment.
	used, err := store.HasPaymentContract(ctx, tx, c.ID, contract.ID)
	if err != nil {
		return err
	}
	if used {
		return ErrConflict
	}
	when, err := time.Parse(time.RFC3339Nano, contract.Completed)
	if err != nil || c.CreatedAt.IsZero() || when.Before(c.CreatedAt.Truncate(time.Second)) || when.After(time.Now()) {
		return ErrContract
	}
	if kind != "repayment" {
		return nil
	}
	funded, err := repaymentNotBefore(ctx, tx, c)
	if err != nil {
		return err
	}
	if when.Before(funded) {
		return ErrContract
	}
	return nil
}

func repaymentNotBefore(ctx context.Context, db store.DBTX, c store.Case) (time.Time, error) {
	// Relative schedules start at verification. A repayment can legitimately
	// finish between the game disbursement and that later verification.
	completed, err := store.FundingCompletion(ctx, db, c.ID)
	if errors.Is(err, pgx.ErrNoRows) || errors.Is(err, pgx.ErrTooManyRows) {
		return time.Time{}, ErrContract
	}
	if err != nil {
		return time.Time{}, err
	}
	if c.FundedAt == nil || c.FundedAt.IsZero() {
		return time.Time{}, ErrContract
	}
	funded := c.FundedAt.Truncate(time.Second)
	if completed != nil {
		funded, err = time.Parse(time.RFC3339Nano, *completed)
		if err != nil {
			return time.Time{}, ErrContract
		}
	}
	if funded.After(time.Now()) || funded.Before(c.CreatedAt.Truncate(time.Second)) || c.CreatedAt.IsZero() {
		return time.Time{}, ErrContract
	}
	return funded.UTC(), nil
}

func (s *Service) createSharedPayment(ctx context.Context, actor string, id int64, in PaymentInput) (store.Payment, error) {
	if id <= 0 || in.Version <= 0 || in.ContractID <= 0 || in.ContractOwnerID <= 0 || in.ContractKind != "character" && in.ContractKind != "corporation" || in.Kind != "disbursement" && in.Kind != "repayment" || s.ReadContractTx == nil || s.Contracts == nil {
		return store.Payment{}, ErrInvalid
	}
	c, e := store.GetCase(ctx, s.db(), id)
	if e != nil {
		return store.Payment{}, e
	}
	p, e := store.SharedPool(ctx, s.db(), false)
	if e != nil {
		return store.Payment{}, e
	}
	// Reject unrelated callers before exposing the loan version or officer
	// availability, and before acquiring shared locks. Recheck before claiming.
	if actor == c.BorrowerAccountID {
		if in.Kind == "disbursement" {
			return store.Payment{}, ErrForbidden
		}
	} else if allowed, err := s.canManage(ctx, actor, p); err != nil || !allowed {
		return store.Payment{}, ErrForbidden
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return store.Payment{}, e
	}
	defer tx.Rollback(ctx)
	if e = s.lockOfficerAccounts(ctx, tx, p, actor, c.BorrowerAccountID); e != nil {
		return store.Payment{}, e
	}
	if e = store.LockCreditAccounts(ctx, tx, c.BorrowerAccountID); e != nil {
		return store.Payment{}, e
	}
	p, e = store.SharedPool(ctx, tx, true)
	if e != nil {
		return store.Payment{}, e
	}
	// Match review/reopen order. Do not let a stale partial repayment advance
	// the case after a reversal or a simultaneous account merge.
	locked, e := store.LockCase(ctx, tx, id)
	if e != nil {
		return store.Payment{}, e
	}
	if locked.PoolID != p.ID || locked.Version != in.Version || locked.BorrowerAccountID != c.BorrowerAccountID || locked.BorrowerCharacterID != c.BorrowerCharacterID {
		return store.Payment{}, ErrConflict
	}
	c = locked
	amount := c.PrincipalMinor
	if in.Kind == "disbursement" {
		if err := fundingReady(ctx, tx, c); err != nil {
			return store.Payment{}, err
		}
		summary, e := store.Summary(ctx, tx, p.ID)
		if e != nil {
			return store.Payment{}, e
		}
		if summary.CashMinor < c.PrincipalMinor {
			return store.Payment{}, ErrLimit
		}
	} else {
		if c.State != "active" && c.State != "defaulted" {
			return store.Payment{}, ErrConflict
		}
		amount = in.ExpectedMinor
	}
	if !validLoanPaymentAmount(amount) {
		return store.Payment{}, ErrInvalid
	}
	ok, e := s.ownsCharacter(ctx, c.BorrowerAccountID, c.BorrowerCharacterID)
	if e != nil || !ok {
		return store.Payment{}, ErrForbidden
	}
	contract, e := s.ReadContractTx(ctx, tx, actor, in.ContractKind, in.ContractOwnerID, in.ContractID)
	if e != nil {
		return store.Payment{}, e
	}
	if contract.ID != in.ContractID || contract.OwnerKind != in.ContractKind || contract.OwnerID != in.ContractOwnerID {
		return store.Payment{}, ErrContract
	}
	officer, e := s.cashOfficer(ctx, p, contract, cashParty{"character", c.BorrowerCharacterID}, amount, in.Kind == "disbursement")
	if e != nil {
		return store.Payment{}, e
	}
	if !independentOfficer(officer, c) {
		return store.Payment{}, ErrContract
	}
	if e = s.guardOfficer(ctx, tx, p, officer.ID); e != nil {
		return store.Payment{}, e
	}
	if actor != c.BorrowerAccountID {
		if allowed, err := s.canManage(ctx, actor, p); err != nil || !allowed {
			return store.Payment{}, ErrForbidden
		}
	}
	if e = checkPaymentContract(ctx, tx, c, in.Kind, contract); e != nil {
		return store.Payment{}, e
	}
	receiver := cashParty{"character", officer.ID}
	if in.Kind == "disbursement" {
		receiver.id = c.BorrowerCharacterID
	}
	if e = s.Contracts.Claim(ctx, tx, contract.ID, "loan", c.ID); e != nil {
		return store.Payment{}, ErrConflict
	}
	payerAccount, receiverAccount := c.BorrowerAccountID, officer.AccountID
	if in.Kind == "disbursement" {
		payerAccount, receiverAccount = receiverAccount, payerAccount
	}
	payment, e := store.CreatePayment(ctx, tx, publicID("LNP"), id, in.Kind, payerAccount, receiverAccount, receiver.id, amount, in.ContractKind, in.ContractOwnerID, in.ContractID, actor)
	if e != nil {
		return payment, e
	}
	evidence, _ := json.Marshal(contract)
	payment, e = store.VerifyPayment(ctx, tx, payment.ID, payment.Version, evidence)
	if e != nil {
		return payment, e
	}
	delta := amount
	if in.Kind == "disbursement" {
		delta = -amount
		c, e = activateFundedCase(ctx, tx, c, actor, contract, time.Now().UTC())
	} else {
		inst, err := store.Installments(ctx, tx, id)
		if err != nil {
			return payment, err
		}
		remaining := amount
		alloc := []struct{ ID, Principal, Interest int64 }{}
		for _, i := range inst {
			pc := min(i.PrincipalMinor-i.PaidPrincipalMinor, remaining)
			remaining -= pc
			ic := min(i.InterestMinor-i.PaidInterestMinor, remaining)
			remaining -= ic
			// Include legacy zero-value periods in the same transaction.
			if pc+ic > 0 || i.PrincipalMinor == 0 && i.InterestMinor == 0 && i.State != "paid" {
				alloc = append(alloc, struct{ ID, Principal, Interest int64 }{i.ID, pc, ic})
			}
		}
		if remaining > 0 {
			return payment, ErrContract
		}
		if e = store.ApplyRepayment(ctx, tx, id, alloc); e != nil {
			return payment, e
		}
		paid, err := store.CasePaid(ctx, tx, id)
		if err != nil {
			return payment, err
		}
		if paid {
			e = store.SettleCase(ctx, tx, id, c.Version)
			if e == nil {
				e = store.ReleaseSecurity(ctx, tx, id)
			}
		} else {
			e = store.AdvancePartialPayment(ctx, tx, id, c.Version)
		}
		if errors.Is(e, pgx.ErrNoRows) {
			e = ErrConflict
		}
	}
	if e != nil {
		return payment, e
	}
	if e = store.PoolLedger(ctx, tx, p.ID, 0, payment.ID, delta, in.Kind, actor); e != nil {
		return payment, e
	}
	if e = store.Audit(ctx, tx, id, actor, "payment_verified", c, payment); e != nil {
		return payment, e
	}
	// Keep both parties in the audit record, not in the other party's response.
	if payment.PayerAccountID != nil && *payment.PayerAccountID != actor {
		payment.PayerAccountID = nil
	}
	if payment.RecipientAccountID != nil && *payment.RecipientAccountID != actor {
		payment.RecipientAccountID = nil
	}
	if e = tx.Commit(ctx); e != nil {
		return payment, e
	}
	s.notifyApprovalChange(ctx, id, p.LenderKind)
	return payment, nil
}

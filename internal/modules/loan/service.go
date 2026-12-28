package loan

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/big"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"glorynavy.local/seat/internal/contractamount"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

var (
	ErrInvalid       = errors.New("invalid loan request")
	ErrForbidden     = errors.New("loan access denied")
	ErrRule          = errors.New("loan rule is not configured")
	ErrLimit         = errors.New("loan credit limit exceeded")
	ErrCoverage      = errors.New("loan guarantee or collateral coverage is insufficient")
	ErrConflict      = errors.New("loan record changed")
	ErrContract      = errors.New("loan contract evidence is not valid")
	ErrRepaymentRisk = errors.New("repayment risk must be reviewed")
)

type Character struct {
	ID        int64  `json:"id,string"`
	Name      string `json:"name"`
	AccountID string `json:"account_id,omitempty"`
	Nickname  string `json:"nickname,omitempty"`
	IsMain    bool   `json:"is_main,omitempty"`
}

type Contract struct {
	ID                  int64
	Title               string `json:"Title,omitempty"`
	OwnerKind           string
	OwnerID             int64
	Type                string
	Status              string
	Price               string
	Reward              string
	IssuerID            int64
	AssigneeID          int64
	AcceptorID          int64
	ForCorporation      bool
	IssuerCorporationID int64
	Items               json.RawMessage
	ItemsReady          bool
	Completed           string
}
type ContractReader interface {
	Read(context.Context, string, string, int64, int64) (Contract, error)
	FindCash(context.Context, string, time.Time) ([]Contract, error)
	Claim(context.Context, pgx.Tx, int64, string, int64) error
}
type ContractAdapter struct {
	ReadFunc     func(context.Context, string, string, int64, int64) (Contract, error)
	FindCashFunc func(context.Context, string, time.Time) ([]Contract, error)
	ClaimFunc    func(context.Context, pgx.Tx, int64, string, int64) error
}

func (a ContractAdapter) Read(ctx context.Context, actor, kind string, owner, id int64) (Contract, error) {
	if a.ReadFunc == nil {
		return Contract{}, ErrContract
	}
	return a.ReadFunc(ctx, actor, kind, owner, id)
}
func (a ContractAdapter) FindCash(ctx context.Context, actor string, since time.Time) ([]Contract, error) {
	if a.FindCashFunc == nil {
		return nil, ErrContract
	}
	return a.FindCashFunc(ctx, actor, since)
}
func (a ContractAdapter) Claim(ctx context.Context, tx pgx.Tx, id int64, module string, ref int64) error {
	if a.ClaimFunc == nil {
		return ErrContract
	}
	return a.ClaimFunc(ctx, tx, id, module, ref)
}

type Service struct {
	AssetChoices          func(context.Context, string, int64) (AssetCatalog, error)
	Pool                  *pgxpool.Pool
	Characters            func(context.Context, string) ([]Character, error)
	GuaranteeCharacters   func(context.Context) ([]Character, error)
	LoanOfficers          func(context.Context, int64) ([]Character, error)
	LockOfficerCharacters func(context.Context, pgx.Tx, []int64) error
	GuardLoanOfficer      func(context.Context, pgx.Tx, int64, int64) error
	CharacterNames        func(context.Context, []int64) (map[int64]string, error)
	CanManagePool         func(context.Context, string, string, int64) (bool, error)
	IsAdministrator       func(context.Context, string) (bool, error)
	Contracts             ContractReader
	LockAccounts          func(context.Context, pgx.Tx, []string) error
	ReadContractTx        func(context.Context, pgx.Tx, string, string, int64, int64) (Contract, error)
	FindCashTx            func(context.Context, pgx.Tx, string, time.Time) ([]Contract, error)
	AccountForCharacter   func(context.Context, int64) (string, error)
	CreditEvidence        func(context.Context, string) (CreditEvidence, error)
	IncomeEvidence        func(context.Context, string, time.Time) (IncomeEvidence, error)
	CollateralValue       func(context.Context, json.RawMessage) (int64, error)
}

// PledgedCollateralQuantities exposes only the type/quantity totals needed to
// keep periodic personal asset support from counting collateral twice.
func (s *Service) PledgedCollateralQuantities(ctx context.Context, account string) (map[int64]int64, error) {
	rows, err := store.CollateralItemsForAccount(ctx, s.db(), account)
	if err != nil {
		return nil, err
	}
	out := map[int64]int64{}
	for _, raw := range rows {
		items, err := collateralQuantities(raw)
		if err != nil {
			return nil, err
		}
		for typeID, quantity := range items {
			if out[typeID] > math.MaxInt64-quantity {
				return nil, ErrRule
			}
			out[typeID] += quantity
		}
	}
	return out, nil
}

// GuaranteeCandidates exposes public character names for invitation selection.
// The account behind a character is resolved again when the invitation is
// submitted, so this directory is never an authorization decision.
func (s *Service) GuaranteeCandidates(ctx context.Context, actor string) ([]Character, error) {
	if s.GuaranteeCharacters == nil || s.Characters == nil {
		return nil, ErrRule
	}
	all, err := s.GuaranteeCharacters(ctx)
	if err != nil {
		return nil, err
	}
	owned, err := s.Characters(ctx, actor)
	if err != nil {
		return nil, err
	}
	exclude := make(map[int64]struct{}, len(owned))
	for _, c := range owned {
		exclude[c.ID] = struct{}{}
	}
	out := make([]Character, 0, len(all))
	seen := make(map[int64]struct{}, len(all))
	for _, c := range all {
		if c.ID <= 0 || strings.TrimSpace(c.Name) == "" {
			continue
		}
		if _, ok := exclude[c.ID]; ok {
			continue
		}
		if _, ok := seen[c.ID]; ok {
			continue
		}
		seen[c.ID] = struct{}{}
		c.AccountID = ""
		c.Nickname = ""
		out = append(out, c)
	}
	return out, nil
}

type ApplicationInput struct {
	PoolID              int64 `json:"pool_id"`
	BorrowerCharacterID int64 `json:"borrower_character_id"`
	PrincipalMinor      int64 `json:"principal_minor"`
	// InterestMinor is retained for old clients but is ignored. New applications
	// always use the current annual policy rate and store that rate on the case.
	InterestMinor    int64 `json:"interest_minor,omitempty"`
	InstallmentCount int   `json:"installment_count"`
	IntervalDays     int   `json:"interval_days"`
	// FirstDueAt is retained for old clients but ignored. The server derives
	// the first due time from successful disbursement plus the selected interval.
	FirstDueAt string `json:"first_due_at,omitempty"`
	// RepaymentDate selects a fixed maturity for a single-payment application.
	RepaymentDate string `json:"repayment_date,omitempty"`
}

const interestDayCountBasis = int64(365)

func validLoanIntervalDays(days int) bool {
	switch days {
	case 1, 3, 7, 14, 30:
		return true
	default:
		return false
	}
}

// simpleAnnualInterest calculates fixed simple interest from an annual nominal
// rate. The term is the requested number of repayment periods, including the
// first period before the first due date. Integer arithmetic keeps ISK cents
// deterministic and rounds only once at the end.
func simpleAnnualInterest(principal int64, annualRateBPS, installmentCount, intervalDays int) (int64, error) {
	if principal <= 0 || annualRateBPS < 0 || annualRateBPS > 10000 || installmentCount < 1 || intervalDays < 1 {
		return 0, ErrInvalid
	}
	n := new(big.Int).Mul(big.NewInt(principal), big.NewInt(int64(annualRateBPS)))
	n.Mul(n, big.NewInt(int64(installmentCount)*int64(intervalDays)))
	d := big.NewInt(10000 * interestDayCountBasis)
	n.Add(n, new(big.Int).Div(new(big.Int).Set(d), big.NewInt(2)))
	n.Quo(n, d)
	if !n.IsInt64() || n.Sign() < 0 {
		return 0, ErrInvalid
	}
	return n.Int64(), nil
}

func repaymentInstallments(principal, interest int64, count, interval int, first time.Time) []store.Installment {
	rows := make([]store.Installment, 0, count)
	pp, pr := principal/int64(count), principal%int64(count)
	ip, ir := interest/int64(count), interest%int64(count)
	for n := 1; n <= count; n++ {
		pc, ic := pp, ip
		if n == count {
			pc += pr
			ic += ir
		}
		rows = append(rows, store.Installment{Sequence: n, DueAt: first.AddDate(0, 0, (n-1)*interval), PrincipalMinor: pc, InterestMinor: ic})
	}
	return rows
}

type ReviewInput struct {
	State               string `json:"state"`
	Version             int64  `json:"version"`
	Note                string `json:"note"`
	RiskAcknowledgement string `json:"risk_acknowledgement,omitempty"`
}
type PaymentInput struct {
	Kind                 string `json:"kind"`
	Version              int64  `json:"version"`
	ContractKind         string `json:"contract_kind"`
	ContractOwnerID      int64  `json:"contract_owner_id"`
	ContractID           int64  `json:"contract_id"`
	RecipientCharacterID int64  `json:"recipient_character_id"`
	ExpectedMinor        int64  `json:"expected_minor"`
}
type GuaranteeInput struct {
	GuarantorAccountID   string `json:"guarantor_account_id"`
	GuarantorCharacterID int64  `json:"guarantor_character_id"`
	AmountMinor          int64  `json:"amount_minor"`
	AllocationMinor      int64  `json:"allocation_minor,omitempty"`
	Note                 string `json:"note"`
}
type CollateralInput struct {
	RequestID       int64           `json:"request_id,string,omitempty"`
	OwnerAccountID  string          `json:"owner_account_id"`
	ContractKind    string          `json:"contract_kind"`
	ContractOwnerID int64           `json:"contract_owner_id"`
	ContractID      int64           `json:"contract_id"`
	Items           json.RawMessage `json:"items"`
	ValuationMinor  int64           `json:"valuation_minor"`
	HaircutBPS      int             `json:"haircut_bps"`
	CoveredMinor    int64           `json:"covered_minor"`
}
type DecisionInput struct {
	Version int64  `json:"version"`
	State   string `json:"state"`
}

func publicID(prefix string) string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return fmt.Sprintf("%s-%s-%s", prefix, time.Now().UTC().Format("20060102"), strings.ToUpper(fmt.Sprintf("%x", b)))
}
func (s *Service) db() store.DBTX { return s.Pool }

func (s *Service) Pools(ctx context.Context, user string, admin bool) ([]store.Pool, error) {
	p, err := store.SharedPool(ctx, s.db(), false)
	if errors.Is(err, pgx.ErrNoRows) {
		return []store.Pool{}, nil
	}
	if err != nil {
		return nil, err
	}
	if p.State != "open" && !admin {
		return []store.Pool{}, nil
	}
	return []store.Pool{s.decoratePool(ctx, p)}, nil
}

func (s *Service) decoratePool(ctx context.Context, p store.Pool) store.Pool {
	// The legacy column remains for historical compatibility, not contract routing.
	p.CustodianCharacterID = nil
	p.CustodianCharacterName = ""
	return p
}

func (s *Service) CanManageSharedPool(ctx context.Context, actor string) (bool, error) {
	p, err := store.SharedPool(ctx, s.db(), false)
	if err != nil {
		return false, err
	}
	return s.canManage(ctx, actor, p)
}
func (s *Service) CreateApplication(ctx context.Context, actor string, in ApplicationInput) (store.Case, error) {
	intervalDays, requestedDue, err := applicationSchedule(in, time.Now().UTC())
	if err != nil {
		return store.Case{}, err
	}
	if in.PoolID <= 0 || in.BorrowerCharacterID <= 0 || in.PrincipalMinor <= 0 || in.InterestMinor < 0 {
		return store.Case{}, ErrInvalid
	}
	if s.Characters == nil {
		return store.Case{}, ErrRule
	}
	chars, e := s.Characters(ctx, actor)
	if e != nil {
		return store.Case{}, e
	}
	found := false
	for _, c := range chars {
		if c.ID == in.BorrowerCharacterID {
			found = true
		}
	}
	if !found {
		return store.Case{}, ErrForbidden
	}
	p, e := store.GetPool(ctx, s.db(), in.PoolID)
	if e != nil {
		return store.Case{}, e
	}
	if p.State != "open" {
		return store.Case{}, ErrRule
	}
	if !p.IsShared {
		return store.Case{}, ErrRule
	}
	if p.LenderKind == "personal" && p.LenderUserID != nil && *p.LenderUserID == actor {
		return store.Case{}, ErrForbidden
	}
	// The pool declares amount and schedule bounds. Interest comes from the
	// versioned annual policy and is frozen into this application below.
	var cfg struct {
		MinPrincipal    int64 `json:"min_principal_minor"`
		MaxInstallments int   `json:"max_installments"`
	}
	if json.Unmarshal(p.Config, &cfg) != nil || cfg.MinPrincipal <= 0 || cfg.MaxInstallments <= 0 {
		return store.Case{}, ErrRule
	}
	if in.PrincipalMinor < cfg.MinPrincipal || in.InstallmentCount > cfg.MaxInstallments {
		return store.Case{}, ErrLimit
	}
	policy, e := store.ReadCreditPolicy(ctx, s.db())
	if e != nil || !validCreditPolicy(policy) {
		return store.Case{}, ErrRule
	}
	interest, e := simpleAnnualInterest(in.PrincipalMinor, policy.AnnualRateBPS, in.InstallmentCount, intervalDays)
	if e != nil {
		return store.Case{}, e
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return store.Case{}, e
	}
	defer tx.Rollback(ctx)
	c, e := store.CreateCase(ctx, tx, publicID("LND"), in.PoolID, actor, in.BorrowerCharacterID, in.PrincipalMinor, interest, policy.AnnualRateBPS, in.InstallmentCount, intervalDays, nil, requestedDue)
	if e != nil {
		return store.Case{}, e
	}
	if e = store.Audit(ctx, tx, c.ID, actor, "submitted", nil, c); e != nil {
		return store.Case{}, e
	}
	if e = tx.Commit(ctx); e != nil {
		return store.Case{}, e
	}
	return c, nil
}

func (s *Service) canManage(ctx context.Context, actor string, p store.Pool) (bool, error) {
	if s.IsAdministrator != nil {
		ok, e := s.IsAdministrator(ctx, actor)
		if e != nil {
			return false, e
		}
		if ok {
			return true, nil
		}
	}
	if p.LenderKind == "personal" && p.LenderUserID != nil && *p.LenderUserID == actor {
		return true, nil
	}
	if p.LenderKind == "corporation" && p.CorporationID != nil && s.CanManagePool != nil {
		return s.CanManagePool(ctx, actor, "corporation", *p.CorporationID)
	}
	return false, nil
}
func (s *Service) Review(ctx context.Context, actor string, id int64, in ReviewInput) (store.Case, error) {
	if id <= 0 || (in.State != "approved" && in.State != "rejected") || in.Version <= 0 || len(in.Note) > 1000 {
		return store.Case{}, ErrInvalid
	}
	c, e := store.GetCase(ctx, s.db(), id)
	if e != nil {
		return store.Case{}, e
	}
	if c.State != "submitted" {
		return store.Case{}, ErrConflict
	}
	p, e := store.GetPool(ctx, s.db(), c.PoolID)
	if e != nil {
		return store.Case{}, e
	}
	ok, e := s.canManage(ctx, actor, p)
	if e != nil || !ok {
		return store.Case{}, ErrForbidden
	}
	if actor == c.BorrowerAccountID {
		return store.Case{}, ErrForbidden
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return store.Case{}, e
	}
	defer tx.Rollback(ctx)
	if in.State == "approved" {
		if e = s.guardAccounts(ctx, tx, c.BorrowerAccountID); e != nil {
			return store.Case{}, e
		}
		if e = store.LockCreditAccounts(ctx, tx, c.BorrowerAccountID); e != nil {
			return store.Case{}, e
		}
		// Match payment creation's pool-before-case lock order. The pool row
		// serializes cash reservations across different borrowers as well.
		if p.IsShared {
			shared, se := store.SharedPool(ctx, tx, true)
			if se != nil {
				return store.Case{}, se
			}
			if shared.ID != p.ID {
				return store.Case{}, ErrConflict
			}
		}
	}
	locked, e := store.LockCase(ctx, tx, id)
	if e != nil {
		return store.Case{}, e
	}
	if locked.Version != in.Version || locked.State != "submitted" || locked.BorrowerAccountID != c.BorrowerAccountID || locked.PoolID != p.ID {
		return store.Case{}, ErrConflict
	}
	c = locked
	var evaluatedCredit store.Credit
	var used, required, coverage int64
	var risk RepaymentRisk
	if in.State == "approved" {
		if p.IsShared {
			summary, se := store.Summary(ctx, tx, p.ID)
			if se != nil {
				return store.Case{}, se
			}
			if summary.AvailableMinor < c.PrincipalMinor {
				return store.Case{}, ErrLimit
			}
		}
		if e = store.LockCreditPolicy(ctx, tx); e != nil {
			return store.Case{}, e
		}
		evaluation, ce := store.LatestCreditEvaluation(ctx, tx, c.BorrowerAccountID)
		policy, pe := store.ReadCreditPolicy(ctx, tx)
		evaluatedCredit = creditFromEvaluation(evaluation)
		if ce != nil || pe != nil || evaluatedCredit.State != "active" || !creditFresh(evaluatedCredit, policy, time.Now().UTC()) {
			return store.Case{}, ErrRule
		}
		used, e = store.UsedResponsibility(ctx, tx, c.BorrowerAccountID)
		if e != nil {
			return store.Case{}, e
		}
		required = requiredCreditCoverage(evaluatedCredit.TotalLimitMinor, used, c.PrincipalMinor)
		coverage, e = store.Coverage(ctx, tx, c.ID)
		if e != nil {
			return store.Case{}, e
		}
		if coverage < required {
			return store.Case{}, ErrCoverage
		}
		if p.IsShared && policy.BorrowerLimitBPS > 0 {
			capital, borrowed, err := store.PoolCapitalAndBorrowed(ctx, tx, p.ID, c.BorrowerAccountID)
			if err != nil {
				return store.Case{}, err
			}
			limit := safeScaled(capital, int64(policy.BorrowerLimitBPS), 10000)
			if borrowed > limit || c.PrincipalMinor > limit-borrowed {
				return store.Case{}, ErrLimit
			}
		}
		obligations, unknown, err := store.OtherRepaymentObligations(ctx, tx, c.BorrowerAccountID, c.ID)
		if err != nil {
			return store.Case{}, err
		}
		risk = repaymentRisk(c, evaluation, policy, obligations, unknown, time.Now().UTC())
		if risk.Status != "adequate" && (risk.Token == "" || in.RiskAcknowledgement != risk.Token) {
			return store.Case{}, ErrRepaymentRisk
		}
	}
	out, e := store.TransitionCase(ctx, tx, id, in.Version, in.State, actor, in.Note)
	if e != nil {
		if errors.Is(e, pgx.ErrNoRows) {
			return store.Case{}, ErrConflict
		}
		return store.Case{}, e
	}
	if in.State == "approved" {
		if e = s.recordCreditEvaluation(ctx, tx, evaluatedCredit); e != nil {
			return store.Case{}, e
		}
		if e = store.Audit(ctx, tx, id, actor, "credit_coverage_checked", nil, map[string]any{
			"model": "single-credit-v1", "total_limit_minor": evaluatedCredit.TotalLimitMinor,
			"used_responsibility_minor": used, "principal_minor": c.PrincipalMinor,
			"required_coverage_minor": required, "approved_coverage_minor": coverage,
			"repayment_risk": risk, "risk_acknowledged": risk.Status != "adequate",
		}); e != nil {
			return store.Case{}, e
		}
	}
	if e = store.Audit(ctx, tx, id, actor, "review", c, out); e != nil {
		return store.Case{}, e
	}
	if e = tx.Commit(ctx); e != nil {
		return store.Case{}, e
	}
	return out, nil
}

func contractMatches(c Contract, expected int64) bool {
	return contractamount.Matches(expected, c.Price) || contractamount.Matches(expected, c.Reward)
}

func hasParty(c Contract, characterID int64) bool {
	return characterID > 0 && (c.IssuerID == characterID || c.AssigneeID == characterID || c.AcceptorID == characterID)
}

func sameJSON(a, b []byte) bool {
	var left, right any
	if json.Unmarshal(a, &left) != nil || json.Unmarshal(b, &right) != nil {
		return false
	}
	la, _ := json.Marshal(left)
	lb, _ := json.Marshal(right)
	return bytes.Equal(la, lb)
}

func (s *Service) contractOwnerMatchesPool(ctx context.Context, p store.Pool, kind string, owner int64) (bool, error) {
	if owner <= 0 {
		return false, nil
	}
	if p.LenderKind == "corporation" {
		return kind == "corporation" && p.CorporationID != nil && *p.CorporationID == owner, nil
	}
	if kind != "character" || p.LenderUserID == nil || s.Characters == nil {
		return false, nil
	}
	chars, err := s.Characters(ctx, *p.LenderUserID)
	if err != nil {
		return false, err
	}
	for _, ch := range chars {
		if ch.ID == owner {
			return true, nil
		}
	}
	return false, nil
}

func (s *Service) CreatePayment(ctx context.Context, actor string, id int64, in PaymentInput) (store.Payment, error) {
	if id <= 0 || in.Version <= 0 || (in.Kind != "disbursement" && in.Kind != "repayment") || in.ContractKind != "character" && in.ContractKind != "corporation" || in.ContractOwnerID <= 0 || in.ContractID <= 0 || s.Contracts == nil {
		return store.Payment{}, ErrInvalid
	}
	c, e := store.GetCase(ctx, s.db(), id)
	if e != nil {
		return store.Payment{}, e
	}
	p, e := store.GetPool(ctx, s.db(), c.PoolID)
	if e != nil {
		return store.Payment{}, e
	}
	payer, recipient := "", ""
	recipientCharacter := c.BorrowerCharacterID
	if in.Kind == "disbursement" {
		if c.State != "approved" && c.State != "funding" {
			return store.Payment{}, ErrConflict
		}
		if p.LenderKind == "personal" && p.LenderUserID != nil {
			payer = *p.LenderUserID
		}
		recipient = c.BorrowerAccountID
	} else {
		if c.State != "active" || in.RecipientCharacterID <= 0 {
			return store.Payment{}, ErrConflict
		}
		payer = c.BorrowerAccountID
		if p.LenderKind == "personal" && p.LenderUserID != nil {
			recipient = *p.LenderUserID
		}
		recipientCharacter = in.RecipientCharacterID
	}
	if payer == actor || recipient == actor || in.Kind == "repayment" && actor == c.BorrowerAccountID { /* allowed participant */
	} else if in.Kind == "disbursement" {
		ok, e := s.canManage(ctx, actor, p)
		if e != nil || !ok {
			return store.Payment{}, ErrForbidden
		}
	} else {
		return store.Payment{}, ErrForbidden
	}
	expected := in.ExpectedMinor
	if in.Kind == "disbursement" {
		expected = c.PrincipalMinor
	} else if expected <= 0 || expected > c.TotalDueMinor {
		return store.Payment{}, ErrInvalid
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return store.Payment{}, e
	}
	defer tx.Rollback(ctx)
	payment, e := store.CreatePayment(ctx, tx, publicID("LNP"), id, in.Kind, payer, recipient, recipientCharacter, expected, in.ContractKind, in.ContractOwnerID, in.ContractID, actor)
	if e != nil {
		return store.Payment{}, e
	}
	contract, e := s.Contracts.Read(ctx, actor, in.ContractKind, in.ContractOwnerID, in.ContractID)
	if e != nil {
		return store.Payment{}, e
	}
	if contract.Status != "finished" || !contractMatches(contract, payment.ExpectedMinor) || contract.Type == "courier" {
		return store.Payment{}, ErrContract
	}
	ownerMatches, e := s.contractOwnerMatchesPool(ctx, p, contract.OwnerKind, contract.OwnerID)
	if in.Kind == "disbursement" {
		if !ownerMatches || !hasParty(contract, c.BorrowerCharacterID) {
			return store.Payment{}, ErrContract
		}
	} else if contract.OwnerKind != "character" || contract.OwnerID != c.BorrowerCharacterID || !hasParty(contract, c.BorrowerCharacterID) || !hasParty(contract, in.RecipientCharacterID) {
		return store.Payment{}, ErrContract
	}
	if e = s.Contracts.Claim(ctx, tx, in.ContractID, "loan", id); e != nil {
		return store.Payment{}, e
	}
	evidence, _ := json.Marshal(map[string]any{"contract_id": contract.ID, "owner_kind": contract.OwnerKind, "owner_id": contract.OwnerID, "status": contract.Status, "price": contract.Price, "reward": contract.Reward, "completed": contract.Completed})
	payment, e = store.VerifyPayment(ctx, tx, payment.ID, payment.Version, evidence)
	if e != nil {
		return store.Payment{}, e
	}
	if in.Kind == "disbursement" {
		c, e = activateFundedCase(ctx, tx, c, actor, contract, time.Now().UTC())
	} else {
		inst, e2 := store.Installments(ctx, tx, id)
		if e2 != nil {
			return store.Payment{}, e2
		}
		remaining := payment.ExpectedMinor
		alloc := []struct{ ID, Principal, Interest int64 }{}
		for _, i := range inst {
			if remaining <= 0 {
				break
			}
			pneed := i.PrincipalMinor - i.PaidPrincipalMinor
			ineed := i.InterestMinor - i.PaidInterestMinor
			take := pneed
			if take > remaining {
				take = remaining
			}
			remaining -= take
			itake := ineed
			if itake > remaining {
				itake = remaining
			}
			remaining -= itake
			if take > 0 || itake > 0 {
				alloc = append(alloc, struct{ ID, Principal, Interest int64 }{i.ID, take, itake})
			}
		}
		if remaining > 0 {
			return store.Payment{}, ErrContract
		}
		if e = store.ApplyRepayment(ctx, tx, id, alloc); e != nil {
			return store.Payment{}, e
		}
		paid, e2 := store.CasePaid(ctx, tx, id)
		if e2 != nil {
			return store.Payment{}, e2
		}
		if paid {
			_, e = store.TransitionCase(ctx, tx, id, c.Version, "settled", actor, "合同已核验还款")
			if e == nil {
				e = store.ReleaseSecurity(ctx, tx, id)
			}
		}
	}
	if e != nil {
		return store.Payment{}, e
	}
	if e = store.Audit(ctx, tx, id, actor, "payment_verified", c, payment); e != nil {
		return store.Payment{}, e
	}
	if e = tx.Commit(ctx); e != nil {
		return store.Payment{}, e
	}
	return payment, nil
}

func (s *Service) AddGuarantee(ctx context.Context, actor string, id int64, in GuaranteeInput) (store.Guarantee, error) {
	if id <= 0 || in.AmountMinor < 0 || in.GuarantorCharacterID <= 0 || len(in.Note) > 500 || in.AmountMinor > 0 && !validLoanPaymentAmount(in.AmountMinor) {
		return store.Guarantee{}, ErrInvalid
	}
	c, e := store.GetCase(ctx, s.db(), id)
	if e != nil {
		return store.Guarantee{}, e
	}
	if actor != c.BorrowerAccountID || c.State != "submitted" && c.State != "awaiting_acceptance" {
		return store.Guarantee{}, ErrForbidden
	}
	if s.AccountForCharacter == nil {
		return store.Guarantee{}, ErrRule
	}
	guarantor, e := s.AccountForCharacter(ctx, in.GuarantorCharacterID)
	if e != nil || guarantor == "" {
		return store.Guarantee{}, ErrForbidden
	}
	if guarantor == actor || in.AmountMinor > c.PrincipalMinor {
		return store.Guarantee{}, ErrInvalid
	}
	policy, pe := s.CreditPolicy(ctx)
	if pe != nil {
		return store.Guarantee{}, pe
	}
	credit, ce := s.Credit(ctx, guarantor)
	if ce != nil {
		return store.Guarantee{}, ce
	}
	if credit.State != "active" || !creditFresh(credit, policy, time.Now().UTC()) {
		return store.Guarantee{}, ErrRule
	}
	usedResponsibility, ce := store.UsedResponsibility(ctx, s.db(), guarantor)
	if ce != nil {
		return store.Guarantee{}, ce
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return store.Guarantee{}, e
	}
	defer tx.Rollback(ctx)
	if e = s.guardAccounts(ctx, tx, actor, guarantor); e != nil {
		return store.Guarantee{}, e
	}
	if e = store.LockCreditAccounts(ctx, tx, actor, guarantor); e != nil {
		return store.Guarantee{}, e
	}
	locked, e := store.LockCase(ctx, tx, id)
	if e != nil {
		return store.Guarantee{}, e
	}
	if locked.BorrowerAccountID != actor || (locked.State != "submitted" && locked.State != "awaiting_acceptance") {
		return store.Guarantee{}, ErrConflict
	}
	security, e := s.caseSecurity(ctx, tx, locked, 0)
	if e != nil {
		return store.Guarantee{}, e
	}
	amount, e := securityAllocation(security, in.AmountMinor, in.AllocationMinor)
	if e != nil {
		return store.Guarantee{}, e
	}
	if amount > safeScaled(locked.PrincipalMinor, int64(policy.GuaranteeCapBPS), 10000) {
		return store.Guarantee{}, ErrCoverage
	}
	// An invitation reserves this case's gap, never the guarantor's credit.
	// Acceptance independently checks and commits the guarantor's capacity.
	if amount > availableGuaranteeCapacity(credit, usedResponsibility) {
		return store.Guarantee{}, ErrLimit
	}
	in.AmountMinor = amount
	previous, e := store.ListGuarantees(ctx, tx, id)
	if e != nil {
		return store.Guarantee{}, e
	}
	for _, g := range previous {
		if g.GuarantorAccountID == guarantor && g.State != "rejected" && g.State != "released" {
			return store.Guarantee{}, ErrConflict
		}
	}
	g, e := store.AddGuarantee(ctx, tx, id, guarantor, in.GuarantorCharacterID, in.AmountMinor, in.Note)
	if e != nil {
		return store.Guarantee{}, e
	}
	return g, tx.Commit(ctx)
}

func availableGuaranteeCapacity(credit store.Credit, usedResponsibility int64) int64 {
	if credit.State != "active" || usedResponsibility < 0 {
		return 0
	}
	responsibilityRemaining := credit.TotalLimitMinor - usedResponsibility
	if responsibilityRemaining <= 0 {
		return 0
	}
	return responsibilityRemaining
}
func (s *Service) DecideGuarantee(ctx context.Context, actor string, id int64, in DecisionInput) (store.Guarantee, error) {
	if in.State != "accepted" && in.State != "rejected" || in.Version <= 0 {
		return store.Guarantee{}, ErrInvalid
	}
	g, err := store.GetGuarantee(ctx, s.db(), id)
	if err != nil {
		return g, err
	}
	if g.State != "invited" {
		return g, ErrConflict
	}
	if actor != g.GuarantorAccountID {
		return g, ErrForbidden
	}
	if in.State == "accepted" {
		caseRow, e := store.GetCase(ctx, s.db(), g.CaseID)
		if e != nil {
			return g, e
		}
		if actor == caseRow.BorrowerAccountID {
			return g, ErrForbidden
		}
		if caseRow.State != "submitted" && caseRow.State != "awaiting_acceptance" {
			return g, ErrConflict
		}
		tx, e := s.Pool.Begin(ctx)
		if e != nil {
			return g, e
		}
		defer tx.Rollback(ctx)
		if e = s.guardAccounts(ctx, tx, actor, caseRow.BorrowerAccountID); e != nil {
			return g, e
		}
		if e = store.LockCreditAccounts(ctx, tx, actor, caseRow.BorrowerAccountID); e != nil {
			return g, e
		}
		lockedCase, e := store.LockCase(ctx, tx, g.CaseID)
		if e != nil || (lockedCase.State != "submitted" && lockedCase.State != "awaiting_acceptance") {
			return g, ErrConflict
		}
		locked, e := store.GetGuarantee(ctx, tx, id)
		if e != nil || locked.Version != in.Version || locked.State != "invited" {
			return g, ErrConflict
		}
		evaluation, ce := store.LatestCreditEvaluation(ctx, tx, actor)
		policy, pe := store.ReadCreditPolicy(ctx, tx)
		credit := creditFromEvaluation(evaluation)
		if ce != nil || pe != nil || credit.State != "active" || !creditFresh(credit, policy, time.Now().UTC()) {
			return g, ErrRule
		}
		used, e := store.UsedResponsibility(ctx, tx, actor)
		if e != nil {
			return g, e
		}
		if g.AmountMinor > availableGuaranteeCapacity(credit, used) {
			return g, ErrLimit
		}
		security, e := s.caseSecurity(ctx, tx, lockedCase, g.ID)
		if e != nil {
			return g, e
		}
		if security.CreditReady && g.AmountMinor > security.UnallocatedMinor {
			return g, ErrConflict
		}
		out, e := store.DecideGuarantee(ctx, tx, id, in.Version, in.State)
		if e != nil {
			return g, e
		}
		if e = store.Audit(ctx, tx, g.CaseID, actor, "guarantee_accepted", g, out); e != nil {
			return g, e
		}
		if e = tx.Commit(ctx); e != nil {
			return g, e
		}
		return out, nil
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return g, e
	}
	defer tx.Rollback(ctx)
	if e = s.guardAccounts(ctx, tx, actor); e != nil {
		return g, e
	}
	out, e := store.DecideGuarantee(ctx, tx, id, in.Version, in.State)
	if errors.Is(e, pgx.ErrNoRows) {
		return g, ErrConflict
	}
	if e != nil {
		return g, e
	}
	if e = store.Audit(ctx, tx, g.CaseID, actor, "guarantee_rejected", g, out); e != nil {
		return g, e
	}
	if e = tx.Commit(ctx); e != nil {
		return g, e
	}
	return out, nil
}
func matchesCollateralEvidence(c Contract, id int64, kind string, owner, source int64) bool {
	return c.ID == id && c.OwnerKind == kind && c.OwnerID == owner &&
		c.Type == "item_exchange" && c.Status == "finished" && c.ItemsReady && len(c.Items) > 0 &&
		!c.ForCorporation && c.IssuerID == source && c.AcceptorID > 0 && c.AcceptorID != source &&
		exactAmount(c.Price, 0) && exactAmount(c.Reward, 0)
}

func (s *Service) AddCollateral(ctx context.Context, actor string, id int64, in CollateralInput) (store.Collateral, error) {
	if id <= 0 || in.RequestID < 0 || in.OwnerAccountID != actor || in.ContractKind != "character" && in.ContractKind != "corporation" || in.ContractOwnerID <= 0 || in.ContractID <= 0 {
		return store.Collateral{}, ErrInvalid
	}
	c, e := store.GetCase(ctx, s.db(), id)
	if e != nil {
		return store.Collateral{}, e
	}
	if actor != c.BorrowerAccountID || c.State == "settled" || c.State == "rejected" || c.State == "cancelled" || c.State == "defaulted" {
		return store.Collateral{}, ErrForbidden
	}
	p, e := store.GetPool(ctx, s.db(), c.PoolID)
	if e != nil {
		return store.Collateral{}, e
	}
	if s.Contracts == nil {
		return store.Collateral{}, ErrRule
	}
	var request store.CollateralRequest
	sourceCharacter := c.BorrowerCharacterID
	if in.RequestID > 0 {
		request, e = store.GetCollateralRequest(ctx, s.db(), in.RequestID)
		if e != nil {
			return store.Collateral{}, e
		}
		if request.CaseID != id || request.State != "awaiting_delivery" {
			return store.Collateral{}, ErrConflict
		}
		if in.ContractKind != "character" || in.ContractOwnerID != request.SourceCharacterID {
			return store.Collateral{}, ErrContract
		}
		sourceCharacter = request.SourceCharacterID
	}
	if request.ID > 0 && request.CoverageMinor == 0 {
		var cfg struct {
			CollateralHaircutBPS int `json:"collateral_haircut_bps"`
		}
		if json.Unmarshal(p.Config, &cfg) != nil || cfg.CollateralHaircutBPS < 1 || cfg.CollateralHaircutBPS > 10000 {
			return store.Collateral{}, ErrRule
		}
		in.HaircutBPS = cfg.CollateralHaircutBPS
	} else {
		in.HaircutBPS = collateralAdvanceBPS
	}
	contract, e := s.Contracts.Read(ctx, actor, in.ContractKind, in.ContractOwnerID, in.ContractID)
	if e != nil || !matchesCollateralEvidence(contract, in.ContractID, in.ContractKind, in.ContractOwnerID, sourceCharacter) || !s.collateralMatchesPool(ctx, p, contract) {
		return store.Collateral{}, ErrContract
	}
	if in.RequestID > 0 && !requestMatchesContract(request, contract) {
		return store.Collateral{}, ErrContract
	}
	if len(in.Items) > 0 && !sameJSON(in.Items, contract.Items) {
		return store.Collateral{}, ErrContract
	}
	if s.CollateralValue == nil {
		return store.Collateral{}, ErrRule
	}
	valuation, ve := s.CollateralValue(ctx, contract.Items)
	if ve != nil || valuation <= 0 {
		return store.Collateral{}, ErrContract
	}
	// Delivery revalues the exact contract items; request coverage remains frozen.
	in.ValuationMinor = valuation
	in.CoveredMinor = coveredByHaircut(valuation, in.HaircutBPS)
	if request.CoverageMinor > 0 {
		if in.CoveredMinor < request.CoverageMinor {
			return store.Collateral{}, ErrCollateralValue
		}
		in.CoveredMinor = request.CoverageMinor
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return store.Collateral{}, e
	}
	defer tx.Rollback(ctx)
	if e = s.lockOfficerAccounts(ctx, tx, p, actor); e != nil {
		return store.Collateral{}, e
	}
	if e = store.LockCreditAccounts(ctx, tx, actor); e != nil {
		return store.Collateral{}, e
	}
	locked, e := store.LockCase(ctx, tx, id)
	if e != nil {
		return store.Collateral{}, e
	}
	if locked.BorrowerAccountID != actor || locked.State == "settled" || locked.State == "rejected" || locked.State == "cancelled" || locked.State == "defaulted" {
		return store.Collateral{}, ErrConflict
	}
	if e = s.guardOfficer(ctx, tx, p, contract.AcceptorID); e != nil {
		return store.Collateral{}, e
	}
	used, err := store.HasCollateralContract(ctx, tx, id, in.ContractID)
	if err != nil {
		return store.Collateral{}, err
	}
	if used {
		return store.Collateral{}, ErrConflict
	}
	if in.RequestID == 0 {
		if locked.State != "submitted" && locked.State != "awaiting_acceptance" {
			return store.Collateral{}, ErrConflict
		}
		security, err := s.caseSecurity(ctx, tx, locked, 0)
		if err != nil {
			return store.Collateral{}, err
		}
		target, err := securityTarget(security, 0)
		if err != nil {
			return store.Collateral{}, err
		}
		if in.CoveredMinor < target {
			return store.Collateral{}, ErrCollateralValue
		}
		in.CoveredMinor = target
	}
	if s.ReadContractTx == nil {
		return store.Collateral{}, ErrRule
	}
	fresh, err := s.ReadContractTx(ctx, tx, actor, in.ContractKind, in.ContractOwnerID, in.ContractID)
	if err != nil || !matchesCollateralEvidence(fresh, in.ContractID, in.ContractKind, in.ContractOwnerID, sourceCharacter) ||
		fresh.AcceptorID != contract.AcceptorID || !sameJSON(contract.Items, fresh.Items) {
		return store.Collateral{}, ErrContract
	}
	if in.RequestID > 0 {
		current, err := store.GetCollateralRequest(ctx, tx, in.RequestID)
		if err != nil {
			return store.Collateral{}, err
		}
		if current.State != "awaiting_delivery" || current.Version != request.Version {
			return store.Collateral{}, ErrConflict
		}
		if current.CaseID != id || !requestMatchesContract(current, fresh) {
			return store.Collateral{}, ErrContract
		}
		if err = s.Contracts.Claim(ctx, tx, in.ContractID, "loan", id); err != nil {
			return store.Collateral{}, err
		}
	}
	out, e := store.AddCollateral(ctx, tx, id, actor, in.ContractKind, in.ContractOwnerID, in.ContractID, contract.Items, in.ValuationMinor, int64(in.HaircutBPS), in.CoveredMinor)
	if e != nil {
		return store.Collateral{}, e
	}
	if in.RequestID > 0 {
		if e = store.FinishCollateralRequest(ctx, tx, request.ID, request.Version, out.ID); e != nil {
			return store.Collateral{}, e
		}
		if e = store.Audit(ctx, tx, id, actor, "collateral_delivered", request, out); e != nil {
			return store.Collateral{}, e
		}
	}
	return out, tx.Commit(ctx)
}

func coveredByHaircut(valuation int64, haircut int) int64 {
	if valuation <= 0 || haircut <= 0 {
		return 0
	}
	q, r := valuation/10000, valuation%10000
	return q*int64(haircut) + r*int64(haircut)/10000
}
func (s *Service) DecideCollateral(ctx context.Context, actor string, id int64, in DecisionInput) (store.Collateral, error) {
	if in.State != "approved" && in.State != "disputed" || in.Version <= 0 {
		return store.Collateral{}, ErrInvalid
	}
	c, err := store.GetCollateral(ctx, s.db(), id)
	if err != nil {
		return c, err
	}
	if c.State != "proposed" {
		return c, ErrConflict
	}
	caseRow, e := store.GetCase(ctx, s.db(), c.CaseID)
	if e != nil {
		return c, e
	}
	p, e := store.GetPool(ctx, s.db(), caseRow.PoolID)
	if e != nil {
		return c, e
	}
	ok, e := s.canManage(ctx, actor, p)
	if e != nil || !ok || actor == caseRow.BorrowerAccountID {
		return c, ErrForbidden
	}
	if caseRow.State != "submitted" && caseRow.State != "awaiting_acceptance" && caseRow.State != "approved" {
		return c, ErrConflict
	}
	if in.State == "approved" {
		var cfg struct {
			CollateralHaircutBPS int `json:"collateral_haircut_bps"`
		}
		if json.Unmarshal(p.Config, &cfg) != nil || (c.HaircutBPS != collateralAdvanceBPS && (cfg.CollateralHaircutBPS < 1 || cfg.CollateralHaircutBPS > 10000 || c.HaircutBPS != cfg.CollateralHaircutBPS)) || c.CoveredMinor > coveredByHaircut(c.ValuationMinor, c.HaircutBPS) {
			return c, ErrRule
		}
		if s.Contracts == nil || s.ReadContractTx == nil {
			return c, ErrRule
		}
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return c, e
	}
	defer tx.Rollback(ctx)
	if in.State == "approved" {
		if e = s.lockOfficerAccounts(ctx, tx, p, actor, caseRow.BorrowerAccountID); e != nil {
			return c, e
		}
	} else if s.LockAccounts != nil {
		if e = s.guardAccounts(ctx, tx, caseRow.BorrowerAccountID); e != nil {
			return c, e
		}
	}
	if in.State == "approved" {
		// Keep the original characters for delivered requests, even if another
		// eligible officer is now the default. Legacy pledges have no request.
		request, err := store.DeliveredCollateralRequest(ctx, tx, c.ID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return c, err
		}
		source := caseRow.BorrowerCharacterID
		if request.ID != 0 {
			source = request.SourceCharacterID
		}
		contract, err := s.ReadContractTx(ctx, tx, actor, c.ContractKind, c.ContractOwnerID, c.ContractID)
		if err != nil || !matchesCollateralEvidence(contract, c.ContractID, c.ContractKind, c.ContractOwnerID, source) ||
			!sameJSON(c.Items, contract.Items) || request.ID != 0 && (request.CaseID != c.CaseID || !requestMatchesContract(request, contract)) {
			return c, ErrContract
		}
		if e = s.guardOfficer(ctx, tx, p, contract.AcceptorID); e != nil {
			return c, e
		}
	}
	lockedCase, e := store.LockCase(ctx, tx, caseRow.ID)
	if e != nil {
		return c, e
	}
	if lockedCase.BorrowerAccountID != caseRow.BorrowerAccountID || (lockedCase.State != "submitted" && lockedCase.State != "awaiting_acceptance" && lockedCase.State != "approved") {
		return c, ErrConflict
	}
	if in.State == "approved" {
		if e = s.Contracts.Claim(ctx, tx, c.ContractID, "loan", c.CaseID); e != nil {
			return c, e
		}
	}
	out, e := store.DecideCollateral(ctx, tx, id, in.Version, in.State)
	if e != nil {
		if errors.Is(e, pgx.ErrNoRows) {
			return c, ErrConflict
		}
		return c, e
	}
	if e = store.Audit(ctx, tx, c.CaseID, actor, "collateral_decision", c, out); e != nil {
		return c, e
	}
	if e = tx.Commit(ctx); e != nil {
		return c, e
	}
	return out, nil
}

func (s *Service) Detail(ctx context.Context, actor string, id int64) (map[string]any, error) {
	c, e := store.GetCase(ctx, s.db(), id)
	if e != nil {
		return nil, e
	}
	visible := actor == c.BorrowerAccountID
	if !visible {
		p, er := store.GetPool(ctx, s.db(), c.PoolID)
		if er != nil {
			return nil, er
		}
		visible, _ = s.canManage(ctx, actor, p)
		if !visible && c.LenderKind == "personal" && c.LenderUserID != nil {
			visible = *c.LenderUserID == actor
		}
	}
	if !visible {
		return nil, ErrForbidden
	}
	ins, e := store.Installments(ctx, s.db(), id)
	if e != nil {
		return nil, e
	}
	gs, e := store.ListGuarantees(ctx, s.db(), id)
	if e != nil {
		return nil, e
	}
	cs, e := store.ListCollateral(ctx, s.db(), id)
	if e != nil {
		return nil, e
	}
	requests, e := store.ListCollateralRequests(ctx, s.db(), id)
	if e != nil {
		return nil, e
	}
	guarantees, borrowerName := s.guaranteeDetails(ctx, gs, c.BorrowerCharacterID)
	out := map[string]any{"case": c, "installments": ins, "guarantees": guarantees, "collateral": cs, "collateral_requests": requests}
	if borrowerName != "" {
		out["borrower_character_name"] = borrowerName
	}
	if c.State == "submitted" || c.State == "awaiting_acceptance" {
		security, err := s.caseSecurity(ctx, s.db(), c, 0)
		if err != nil {
			return nil, err
		}
		out["security"] = security
		if actor != c.BorrowerAccountID {
			pool, err := store.GetPool(ctx, s.db(), c.PoolID)
			if err != nil {
				return nil, err
			}
			allowed, err := s.canManage(ctx, actor, pool)
			if err != nil {
				return nil, err
			}
			if allowed {
				e, ee := store.LatestCreditEvaluation(ctx, s.db(), c.BorrowerAccountID)
				p, pe := store.ReadCreditPolicy(ctx, s.db())
				if ee == nil && pe == nil && creditFromEvaluation(e).State == "active" && creditFresh(creditFromEvaluation(e), p, time.Now().UTC()) {
					obligations, unknown, err := store.OtherRepaymentObligations(ctx, s.db(), c.BorrowerAccountID, c.ID)
					if err != nil {
						return nil, err
					}
					out["repayment_risk"] = repaymentRisk(c, e, p, obligations, unknown, time.Now().UTC())
				} else {
					out["repayment_risk"] = RepaymentRisk{Status: "unavailable"}
				}
			}
		}
	}
	return out, nil
}
func (s *Service) Guarantees(ctx context.Context, actor string) ([]store.Guarantee, error) {
	return store.ListGuaranteesForAccount(ctx, s.db(), actor)
}
func (s *Service) List(ctx context.Context, actor string, admin bool) ([]store.Case, error) {
	if admin {
		return store.ListCases(ctx, s.db(), actor, true)
	}
	pools, err := store.ListAllPools(ctx, s.db())
	if err != nil {
		return nil, err
	}
	corporations := []int64{}
	for _, p := range pools {
		if p.LenderKind != "corporation" || p.CorporationID == nil {
			continue
		}
		ok, e := s.canManage(ctx, actor, p)
		if e != nil {
			return nil, e
		}
		if ok {
			corporations = append(corporations, *p.CorporationID)
		}
	}
	return store.ListCasesForCorporations(ctx, s.db(), actor, corporations)
}

func queryInt(q url.Values, key string) (int64, error) {
	v := q.Get(key)
	if v == "" {
		return 0, nil
	}
	return strconv.ParseInt(v, 10, 64)
}

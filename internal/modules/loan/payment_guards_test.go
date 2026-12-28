package loan

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func TestSharedPaymentGuards(t *testing.T) {
	const amount = int64(10000)
	f := newSingleCreditFixture(t, 10*amount)
	borrower, outsider := f.account(), f.account()
	f.s.Characters = func(context.Context, string) ([]Character, error) { return []Character{{ID: 111}}, nil }
	setTestOfficers(f.s, Character{ID: 333, AccountID: f.manager})
	f.s.Contracts = ContractAdapter{ClaimFunc: eve.ClaimDeliveryTx}
	contract := Contract{ID: 800, OwnerKind: "character", OwnerID: 333, Type: "item_exchange", Status: "finished", ItemsReady: true, Items: []byte("[]"), Price: "0", Reward: "100", IssuerID: 333, AcceptorID: 111}
	f.s.ReadContractTx = func(context.Context, pgx.Tx, string, string, int64, int64) (Contract, error) {
		return contract, nil
	}
	approved := func(t *testing.T) store.Case {
		t.Helper()
		c := f.application(borrower, amount)
		c, err := store.TransitionCase(f.ctx, f.db, c.ID, c.Version, "approved", f.manager, "")
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	check := func(t *testing.T, c store.Case, actor, kind string, expected error) {
		t.Helper()
		contract.ID++
		contract.Completed = time.Now().UTC().Format(time.RFC3339Nano)
		in := PaymentInput{Kind: kind, Version: c.Version, ContractKind: contract.OwnerKind, ContractOwnerID: contract.OwnerID, ContractID: contract.ID}
		if kind == "repayment" {
			in.ExpectedMinor = 5000
		}
		payment, err := f.s.CreatePayment(f.ctx, actor, c.ID, in)
		if !errors.Is(err, expected) {
			t.Errorf("%s returned %v, want %v", kind, err, expected)
		}
		if expected == nil {
			if payment.State != "verified" {
				t.Errorf("unverified payment: %s", payment.State)
			}
			if payment.RecipientAccountID != nil || payment.PayerAccountID == nil || *payment.PayerAccountID != actor {
				t.Error("verified response must not expose the other account")
			}
			return
		}
		var intents, claims int
		if err := f.db.QueryRow(f.ctx, `SELECT (SELECT count(*) FROM loan_payment_intents WHERE contract_id=$1),
		  (SELECT count(*) FROM eve_delivery_claims WHERE contract_id=$1)`, contract.ID).Scan(&intents, &claims); err != nil || intents+claims != 0 {
			t.Errorf("blocked payment left %d intents, %d claims: %v", intents, claims, err)
		}
	}
	checkDisburse := func(t *testing.T, actor string, c store.Case, allowed, officerUnavailable bool) {
		t.Helper()
		detail, err := f.s.Detail(f.ctx, actor, c.ID)
		if err != nil {
			t.Fatal(err)
		}
		if detail["can_disburse"] != allowed || detail["can_repay"] != false || detail["payment_officer_unavailable"] != officerUnavailable {
			t.Errorf("unexpected actions: disburse=%v repay=%v missingOfficer=%v", detail["can_disburse"], detail["can_repay"], detail["payment_officer_unavailable"])
		}
		if _, exposed := detail["payment_officers"]; exposed != allowed {
			t.Error("officer list visibility did not match disbursement authority")
		}
		rows, err := json.Marshal(detail["payments"])
		if err != nil || string(rows) != "[]" {
			t.Errorf("expected empty payment list, got %s (%v)", rows, err)
		}
	}
	t.Run("approval does not bypass pending collateral", func(t *testing.T) {
		c := approved(t)
		if _, err := store.InsertCollateralRequest(f.ctx, f.db, store.CollateralRequest{
			PublicID: publicID("LCR"), CaseID: c.ID, SourceCharacterID: 111, RecipientCharacterID: 333,
			Selections: json.RawMessage(`[{"item_id":"9","quantity":1}]`), Items: json.RawMessage(`[{"type_id":34,"quantity":1}]`),
			ObservedAt: time.Now(), ValuationMinor: 12500, CoverageMinor: amount,
		}); err != nil {
			t.Fatal(err)
		}
		checkDisburse(t, f.manager, c, false, false)
		check(t, c, f.manager, "disbursement", ErrCoverage)
		c = approved(t)
		f.collateral(c, amount, "proposed")
		checkDisburse(t, f.manager, c, false, false)
		check(t, c, f.manager, "disbursement", ErrCoverage)
	})
	t.Run("officer absent or permissions lost after preview", func(t *testing.T) {
		c := approved(t)
		setTestOfficers(f.s)
		valid := Character{ID: 333, Name: "Officer", AccountID: f.manager, Nickname: "Private"}
		defer setTestOfficers(f.s, valid)
		checkDisburse(t, f.manager, c, false, true)
		checkDisburse(t, borrower, c, false, false)
		check(t, c, f.manager, "disbursement", ErrOfficer)
		stale := c
		stale.Version++
		check(t, stale, outsider, "repayment", ErrForbidden)
		check(t, stale, outsider, "disbursement", ErrForbidden)
		check(t, stale, borrower, "disbursement", ErrForbidden)
		setTestOfficers(f.s, Character{ID: 334, AccountID: borrower, IsMain: true}, valid)
		checkDisburse(t, f.manager, c, true, false)
		checkDisburse(t, borrower, c, false, false)
		detail, err := f.s.Detail(f.ctx, f.manager, c.ID)
		if err != nil {
			t.Fatal(err)
		}
		list, err := json.Marshal(detail["payment_officers"])
		if err != nil || string(list) != `[{"id":"333","name":"Officer","is_main":false}]` {
			t.Fatalf("unexpected officer projection: %s (%v)", list, err)
		}
		f.s.GuardLoanOfficer = func(context.Context, pgx.Tx, int64, int64) error { return ErrOfficer }
		check(t, c, f.manager, "disbursement", ErrOfficer)
		admin := f.s.IsAdministrator
		defer func() { f.s.IsAdministrator = admin }()
		f.s.GuardLoanOfficer = func(context.Context, pgx.Tx, int64, int64) error {
			f.s.IsAdministrator = func(context.Context, string) (bool, error) { return false, nil }
			return nil
		}
		check(t, c, f.manager, "disbursement", ErrForbidden)
	})
	t.Run("officer cannot use their own borrower alt", func(t *testing.T) {
		c := approved(t)
		setTestOfficers(f.s, Character{ID: 333, AccountID: borrower})
		defer setTestOfficers(f.s, Character{ID: 333, AccountID: f.manager})
		checkDisburse(t, f.manager, c, false, true)
		check(t, c, f.manager, "disbursement", ErrContract)
	})
	t.Run("deposit memo is not funding", func(t *testing.T) {
		c := approved(t)
		contract.Title = "GNV-LOAN-DEPOSIT-9"
		defer func() { contract.Title = "" }()
		check(t, c, f.manager, "disbursement", ErrContract)
	})
	t.Run("a partial payment consumes the version once", func(t *testing.T) {
		c := approved(t)
		check(t, c, f.manager, "disbursement", nil)
		c, err := store.GetCase(f.ctx, f.db, c.ID)
		if err != nil {
			t.Fatal(err)
		}
		read := f.s.ReadContractTx
		defer func() { f.s.ReadContractTx = read }()
		f.s.ReadContractTx = func(_ context.Context, _ pgx.Tx, _, _ string, _, id int64) (Contract, error) {
			row := contract
			row.ID, row.IssuerID, row.AcceptorID, row.Reward = id, 111, 333, "40"
			row.Completed = time.Now().UTC().Format(time.RFC3339Nano)
			return row, nil
		}
		start := make(chan struct{})
		done := make(chan error, 2)
		for _, id := range []int64{1011, 1012} {
			go func(id int64) {
				<-start
				_, err := f.s.CreatePayment(f.ctx, borrower, c.ID, PaymentInput{Kind: "repayment", Version: c.Version,
					ContractKind: "character", ContractOwnerID: 333, ContractID: id, ExpectedMinor: 4000})
				done <- err
			}(id)
		}
		close(start)
		first, second := <-done, <-done
		if first != nil {
			first, second = second, first
		}
		if first != nil || !errors.Is(second, ErrConflict) {
			t.Fatalf("concurrent payments: %v and %v", first, second)
		}
		current, err := store.GetCase(f.ctx, f.db, c.ID)
		if err != nil || current.Version != c.Version+1 || current.State != "active" {
			t.Fatalf("version/state: %d %s %v", current.Version, current.State, err)
		}
		var claims, receipts, ledger int
		if err := f.db.QueryRow(f.ctx, `SELECT (SELECT count(*) FROM eve_delivery_claims WHERE contract_id IN (1011,1012)),
			(SELECT count(*) FROM loan_payment_intents WHERE contract_id IN (1011,1012)),
			(SELECT count(*) FROM loan_pool_ledger WHERE payment_id IN
				(SELECT id FROM loan_payment_intents WHERE contract_id IN (1011,1012)))`).Scan(&claims, &receipts, &ledger); err != nil || claims != 1 || receipts != 1 || ledger != 1 {
			t.Fatalf("claims=%d receipts=%d ledger=%d err=%v", claims, receipts, ledger, err)
		}
	})
	t.Run("repayment purpose and paid detail", func(t *testing.T) {
		c := approved(t)
		if _, err := f.s.Detail(f.ctx, outsider, c.ID); !errors.Is(err, ErrForbidden) {
			t.Errorf("outsider saw loan: %v", err)
		}
		check(t, c, borrower, "disbursement", ErrForbidden)
		check(t, c, f.manager, "disbursement", nil)
		c, err := store.GetCase(f.ctx, f.db, c.ID)
		if err != nil {
			t.Fatal(err)
		}
		contract.IssuerID, contract.AcceptorID, contract.Reward = 111, 333, "50"
		contract.Title = " GNV-LOAN-DEPOSIT-13 "
		check(t, c, borrower, "repayment", ErrContract)
		contract.Title = ""
		check(t, c, borrower, "repayment", nil)
		check(t, c, borrower, "repayment", ErrConflict)
		for _, user := range []string{borrower, f.manager} {
			detail, err := f.s.Detail(f.ctx, user, c.ID)
			if err != nil {
				t.Fatal(err)
			}
			if detail["can_disburse"] != false || detail["can_repay"] != true {
				t.Errorf("missing action flags: %v %v", detail["can_disburse"], detail["can_repay"])
			}
			data, _ := json.Marshal(detail["payments"])
			var rows []map[string]any
			if err := json.Unmarshal(data, &rows); err != nil || len(rows) != 2 {
				t.Errorf("verified receipts missing: %v %d", err, len(rows))
				continue
			}
			for _, row := range rows {
				if len(row) != 3 || row["contract_id"] == nil || row["kind"] == nil || row["expected_minor"] == nil {
					t.Error("unexpected receipt fields")
				}
			}
		}
	})
}

func TestPersonalDepositCannotPayOwnOfficerAlt(t *testing.T) {
	f := newSingleCreditFixture(t, 100000)
	lender := f.account()
	f.s.Characters = func(context.Context, string) ([]Character, error) { return []Character{{ID: 111}}, nil }
	setTestOfficers(f.s, Character{ID: 333, AccountID: lender})
	f.s.Contracts = ContractAdapter{ClaimFunc: eve.ClaimDeliveryTx}
	c, err := f.s.AddContribution(f.ctx, lender, ContributionInput{LenderKind: "personal", SourceCharacterID: 111, AmountMinor: 10000})
	if err != nil {
		t.Fatal(err)
	}
	contract := Contract{ID: 999, OwnerKind: "character", OwnerID: 111, Type: "item_exchange", Status: "finished", ItemsReady: true,
		Items: []byte("[]"), IssuerID: 111, AcceptorID: 333, Price: "0", Reward: "100", Completed: time.Now().UTC().Format(time.RFC3339Nano), Title: depositMemo(c.ID)}
	f.s.ReadContractTx = func(context.Context, pgx.Tx, string, string, int64, int64) (Contract, error) { return contract, nil }
	in := DepositInput{Version: c.Version, ContractKind: "character", ContractOwnerID: 111, ContractID: 999}
	if _, err := f.s.VerifyContribution(f.ctx, lender, c.ID, in); !errors.Is(err, ErrContract) {
		t.Fatalf("self deposit: %v", err)
	}
	var claims int
	if err := f.db.QueryRow(f.ctx, `SELECT count(*) FROM eve_delivery_claims WHERE contract_id=999`).Scan(&claims); err != nil || claims != 0 {
		t.Fatalf("failed deposit claimed: %d %v", claims, err)
	}
	setTestOfficers(f.s, Character{ID: 334, AccountID: f.manager})
	contract.AcceptorID, contract.ID, in.ContractID = 334, 1000, 1000
	out, err := f.s.VerifyContribution(f.ctx, lender, c.ID, in)
	if err != nil || out.State != "funded" {
		t.Fatalf("valid independent officer: %s %v", out.State, err)
	}
}

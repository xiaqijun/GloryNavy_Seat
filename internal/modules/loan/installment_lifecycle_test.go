package loan

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func TestSharedPoolInstallmentLifecycle(t *testing.T) {
	const initial, deposit, principal, gap int64 = 100_000, 500_000_000, 300_000_001, 100_000_000
	f := newSingleCreditFixture(t, initial)
	lender, borrower, guarantor := f.account(), f.account(), f.account()
	if _, err := f.db.Exec(f.ctx, `UPDATE loan_pools SET config='{"min_principal_minor":100,"max_installments":12}' WHERE id=$1`, f.poolID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec(f.ctx, `CREATE TABLE test_claims(id bigint PRIMARY KEY)`); err != nil {
		t.Fatal(err)
	}
	f.s.Characters = func(_ context.Context, actor string) ([]Character, error) {
		switch actor {
		case lender:
			return []Character{{ID: 444}}, nil
		case borrower:
			return []Character{{ID: 111}}, nil
		}
		return nil, ErrForbidden
	}
	setTestOfficers(f.s, Character{ID: 333, AccountID: f.manager, IsMain: true})
	contract := Contract{ID: 7101, OwnerKind: "character", OwnerID: 333, IssuerID: 444, AcceptorID: 333, Type: "item_exchange", Status: "finished", Completed: time.Now().UTC().Format(time.RFC3339), Items: []byte("[]"), ItemsReady: true, Price: "0", Reward: "5000000"}
	f.s.ReadContractTx = func(context.Context, pgx.Tx, string, string, int64, int64) (Contract, error) { return contract, nil }
	f.s.Contracts = ContractAdapter{ClaimFunc: func(ctx context.Context, tx pgx.Tx, id int64, _ string, _ int64) error {
		_, err := tx.Exec(ctx, `INSERT INTO test_claims VALUES($1)`, id)
		return err
	}}
	check := func(pending, funded, reserved, disbursed, cash int64) {
		t.Helper()
		got, err := store.Summary(f.ctx, f.db, f.poolID)
		want := store.PoolSummary{PendingMinor: pending, FundedMinor: funded, ReservedMinor: reserved, DisbursedMinor: disbursed, CashMinor: cash, AvailableMinor: cash - reserved}
		if err != nil || got != want {
			t.Fatalf("pool summary = %+v, want %+v, err=%v", got, want, err)
		}
	}
	entry, err := f.s.AddContribution(f.ctx, lender, ContributionInput{LenderKind: "personal", SourceCharacterID: 444, AmountMinor: deposit})
	if err != nil {
		t.Fatal(err)
	}
	check(deposit, 0, 0, 0, initial)
	if _, err = f.s.VerifyContribution(f.ctx, lender, entry.ID, DepositInput{Version: entry.Version, ContractKind: "character", ContractOwnerID: 333, ContractID: contract.ID}); err != nil {
		t.Fatal(err)
	}
	const capital = initial + deposit
	check(0, deposit, 0, 0, capital)

	f.credit(borrower, principal-gap, "active", 0)
	c, err := f.s.CreateApplication(f.ctx, borrower, ApplicationInput{PoolID: f.poolID, BorrowerCharacterID: 111, PrincipalMinor: principal, InstallmentCount: 2, IntervalDays: 30})
	if err != nil {
		t.Fatal(err)
	}
	f.guarantee(c, guarantor, gap/2, "accepted")
	if err = f.approve(c); !errors.Is(err, ErrCoverage) {
		t.Fatal("incomplete coverage", err)
	}
	f.collateral(c, gap/2, "approved")
	if err = f.approve(c); err != nil {
		t.Fatal(err)
	}
	check(0, deposit, principal, 0, capital)
	reload := func(state string) {
		t.Helper()
		current, err := store.GetCase(f.ctx, f.db, c.ID)
		if err != nil || current.State != state {
			t.Fatalf("state=%q want %q: %v", current.State, state, err)
		}
		c = current
	}
	reload("approved")
	payment := func(id, amount int64, kind string) error {
		t.Helper()
		actor := borrower
		contract.ID = id
		contract.IssuerID, contract.AcceptorID = 111, 333
		if kind == "disbursement" {
			actor = f.manager
			contract.IssuerID, contract.AcceptorID = 333, 111
		}
		contract.Completed = time.Now().UTC().Format(time.RFC3339)
		contract.Reward = fmt.Sprintf("%d.%02d", amount/100, amount%100)
		_, err := f.s.createSharedPayment(f.ctx, actor, c.ID, PaymentInput{Version: c.Version, Kind: kind, ContractKind: contract.OwnerKind, ContractOwnerID: contract.OwnerID, ContractID: id, ExpectedMinor: amount})
		return err
	}
	if err = payment(7102, principal, "disbursement"); err != nil {
		t.Fatal(err)
	}
	reload("active")
	check(0, deposit, 0, principal, capital-principal)
	rows, err := store.Installments(f.ctx, f.db, c.ID)
	if err != nil || len(rows) != 2 || c.InterestMinor <= 0 {
		t.Fatal(rows, err)
	}
	// Cross the first due amount by 0.01 ISK and leave the second installment open.
	paid := rows[0].PrincipalMinor + rows[0].InterestMinor + 1
	if err = payment(7103, paid, "repayment"); err != nil {
		t.Fatal(err)
	}
	reload("active")
	rows, err = store.Installments(f.ctx, f.db, c.ID)
	if err != nil || len(rows) != 2 || rows[0].State != "paid" || rows[1].State != "partial" || rows[1].PaidPrincipalMinor != 1 {
		t.Fatal(rows, err)
	}
	if v, err := store.Coverage(f.ctx, f.db, c.ID); err != nil || v != gap {
		t.Fatal("early release", v, err)
	}
	if err = payment(7103, paid, "repayment"); !errors.Is(err, ErrConflict) {
		t.Fatal("duplicate contract", err)
	}
	remaining := c.TotalDueMinor - paid
	if err = payment(7104, remaining+1, "repayment"); !errors.Is(err, ErrContract) {
		t.Fatal("overpayment", err)
	}
	check(0, deposit, 0, principal, capital-principal+paid)
	if err = payment(7105, remaining, "repayment"); err != nil {
		t.Fatal(err)
	}
	reload("settled")
	check(0, deposit, 0, principal, capital+c.InterestMinor)
	if v, err := store.Coverage(f.ctx, f.db, c.ID); err != nil || v != 0 {
		t.Fatal("coverage after settlement", v, err)
	}
	var claims int
	if err = f.db.QueryRow(f.ctx, `SELECT count(*) FROM test_claims`).Scan(&claims); err != nil || claims != 4 {
		t.Fatal(claims, err)
	}
}

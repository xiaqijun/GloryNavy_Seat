package loan

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func TestSharedPaymentChecksContractChronology(t *testing.T) {
	const amount = int64(10000)
	f := newSingleCreditFixture(t, 10*amount)
	borrower := f.account()
	f.s.Characters = func(context.Context, string) ([]Character, error) { return []Character{{ID: 111}}, nil }
	setTestOfficers(f.s, Character{ID: 333, AccountID: f.manager})
	if _, err := f.db.Exec(f.ctx, `CREATE TABLE payment_claims (id bigint PRIMARY KEY)`); err != nil {
		t.Fatal(err)
	}
	contract := Contract{OwnerKind: "character", OwnerID: 333, Type: "item_exchange", Status: "finished", ItemsReady: true, Items: []byte("[]"), Price: "0", Reward: "100"}
	f.s.ReadContractTx = func(context.Context, pgx.Tx, string, string, int64, int64) (Contract, error) {
		return contract, nil
	}
	f.s.Contracts = ContractAdapter{ClaimFunc: func(ctx context.Context, tx pgx.Tx, id int64, _ string, _ int64) error {
		_, err := tx.Exec(ctx, `INSERT INTO payment_claims VALUES ($1)`, id)
		return err
	}}

	now := time.Now().UTC().Truncate(time.Second)
	funding := now.Add(-time.Hour)
	newCase := func(t *testing.T) store.Case {
		t.Helper()
		c := f.application(borrower, amount)
		if _, err := f.db.Exec(f.ctx, `UPDATE loan_cases SET created_at=$2 WHERE id=$1`, c.ID, now.Add(-2*time.Hour)); err != nil {
			t.Fatal(err)
		}
		c, err := store.TransitionCase(f.ctx, f.db, c.ID, c.Version, "approved", f.manager, "")
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	pay := func(c store.Case, kind, completed string) error {
		contract.ID++
		contract.Completed = completed
		actor := f.manager
		contract.IssuerID, contract.AcceptorID = 333, 111
		if kind == "repayment" {
			actor = borrower
			contract.IssuerID, contract.AcceptorID = 111, 333
		}
		_, err := f.s.createSharedPayment(f.ctx, actor, c.ID, PaymentInput{
			Version: c.Version, Kind: kind, ExpectedMinor: amount,
			ContractKind: contract.OwnerKind, ContractOwnerID: contract.OwnerID, ContractID: contract.ID,
		})
		return err
	}
	assertBlocked := func(t *testing.T, c store.Case, kind, completed string) {
		t.Helper()
		if err := pay(c, kind, completed); !errors.Is(err, ErrContract) {
			t.Errorf("%s accepted %q: %v", kind, completed, err)
		}
		var claims, payments int
		err := f.db.QueryRow(f.ctx, `SELECT (SELECT count(*) FROM payment_claims WHERE id=$1),
			(SELECT count(*) FROM loan_payment_intents WHERE contract_id=$1)`, contract.ID).Scan(&claims, &payments)
		if err != nil || claims != 0 || payments != 0 {
			t.Errorf("invalid contract left claims=%d payments=%d err=%v", claims, payments, err)
		}
		got, err := store.GetCase(f.ctx, f.db, c.ID)
		if err != nil || got.Version != c.Version || got.State != c.State {
			t.Errorf("case changed to %s v%d: %v", got.State, got.Version, err)
		}
	}
	for _, tc := range []struct{ name, kind, completed string }{
		{"before application", "disbursement", now.Add(-3 * time.Hour).Format(time.RFC3339)},
		{"future funding", "disbursement", now.Add(time.Hour).Format(time.RFC3339)},
		{"before funding", "repayment", funding.Add(-time.Second).Format(time.RFC3339)},
		{"future repayment", "repayment", now.Add(time.Hour).Format(time.RFC3339)},
		{"invalid repayment", "repayment", "not-a-time"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := newCase(t)
			if tc.kind == "repayment" {
				if err := pay(c, "disbursement", funding.Format(time.RFC3339)); err != nil {
					t.Fatal(err)
				}
				var err error
				c, err = store.GetCase(f.ctx, f.db, c.ID)
				if err != nil {
					t.Fatal(err)
				}
			}
			assertBlocked(t, c, tc.kind, tc.completed)
		})
	}
	t.Run("same second before delayed sync", func(t *testing.T) {
		c := newCase(t)
		if err := pay(c, "disbursement", funding.Format(time.RFC3339)); err != nil {
			t.Fatal(err)
		}
		c, err := store.GetCase(f.ctx, f.db, c.ID)
		if err != nil {
			t.Fatal(err)
		}
		if err := pay(c, "repayment", funding.In(loanCalendarZone).Format(time.RFC3339)); err != nil {
			t.Fatal(err)
		}
	})
}

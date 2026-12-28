package loan

import (
	"context"
	"errors"
	"strconv"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func TestDepositIdentityAndAmbiguity(t *testing.T) {
	f := newSingleCreditFixture(t, 100_000)
	lender := f.account()
	f.s.Characters = func(context.Context, string) ([]Character, error) { return []Character{{ID: 111}}, nil }
	setTestOfficers(f.s, Character{ID: 333, AccountID: f.manager})
	var visible, locked []Contract
	var current Contract
	f.s.Contracts = ContractAdapter{
		ClaimFunc:    eve.ClaimDeliveryTx,
		FindCashFunc: func(context.Context, string, time.Time) ([]Contract, error) { return visible, nil },
	}
	f.s.FindCashTx = func(context.Context, pgx.Tx, string, time.Time) ([]Contract, error) { return locked, nil }
	f.s.ReadContractTx = func(context.Context, pgx.Tx, string, string, int64, int64) (Contract, error) { return current, nil }
	deposit := func() store.Contribution {
		t.Helper()
		c, err := f.s.AddContribution(f.ctx, lender, ContributionInput{LenderKind: "personal", SourceCharacterID: 111, AmountMinor: 10000})
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	first := deposit()
	legacy := Contract{ID: 401, OwnerKind: "character", OwnerID: 111, Type: "item_exchange", Status: "finished", ItemsReady: true,
		Items: []byte("[]"), Price: "0", Reward: "100", IssuerID: 111, AcceptorID: 333, Completed: time.Now().UTC().Format(time.RFC3339Nano)}
	named := legacy
	named.Title = "GNV-LOAN-DEPOSIT-" + strconv.FormatInt(first.ID, 10)
	reject := func(reason string, initial, reread []Contract, evidence Contract) {
		t.Helper()
		visible, locked, current = initial, reread, evidence
		if _, err := f.s.AutoVerifyContribution(f.ctx, lender, first.ID, first.Version); !errors.Is(err, ErrContract) {
			t.Fatalf("%s: %v", reason, err)
		}
	}
	for _, title := range []string{"GNV-LOAN-DEPOSIT-9999", named.Title + "0", "偿还贷款"} {
		wrong := legacy
		wrong.Title = title
		reject("foreign title", []Contract{wrong}, []Contract{wrong}, wrong)
		_, err := f.s.VerifyContribution(f.ctx, lender, first.ID, DepositInput{
			Version: first.Version, ContractKind: wrong.OwnerKind, ContractOwnerID: wrong.OwnerID, ContractID: wrong.ID,
		})
		if !errors.Is(err, ErrContract) {
			t.Fatalf("manual verification accepted %q: %v", title, err)
		}
	}
	future := named
	future.Completed = time.Now().UTC().Add(time.Hour).Format(time.RFC3339)
	reject("future payment", []Contract{future}, []Contract{future}, future)
	other := named
	other.ID++
	reject("shared memo", []Contract{named, other}, []Contract{named, other}, named)
	reject("second match during verification", []Contract{named}, []Contract{named, other}, named)
	reject("memo removed during verification", []Contract{named}, []Contract{legacy}, legacy)
	reject("final evidence differs from search", []Contract{named}, []Contract{named}, legacy)
	reject("disagreeing owner snapshots", []Contract{named, legacy}, []Contract{named, legacy}, named)
	other.Title = ""
	reject("two unlabelled contracts", []Contract{legacy, other}, []Contract{legacy, other}, legacy)
	c := f.application(lender, 20000)
	if _, err := f.db.Exec(f.ctx, "UPDATE loan_cases SET state='active' WHERE id=$1", c.ID); err != nil {
		t.Fatal(err)
	}
	legacy.Completed = time.Now().UTC().Format(time.RFC3339Nano)
	reject("possible partial repayment", []Contract{legacy}, []Contract{legacy}, legacy)
	if _, err := f.db.Exec(f.ctx, "UPDATE loan_cases SET state='settled' WHERE id=$1", c.ID); err != nil {
		t.Fatal(err)
	}
	second := deposit()
	legacy.Completed = time.Now().UTC().Format(time.RFC3339Nano)
	reject("same payer and amount", []Contract{legacy}, []Contract{legacy}, legacy)
	// A unique explicit memo wins, even when the newer payment has no memo.
	duplicate := named
	duplicate.OwnerID = 333
	visible, locked, current = []Contract{other, duplicate, named}, []Contract{named, other}, named
	got, err := f.s.AutoVerifyContribution(f.ctx, lender, first.ID, first.Version)
	if err != nil || got.State != "funded" || got.ContractID == nil || *got.ContractID != named.ID {
		t.Fatalf("named deposit: %+v %v", got, err)
	}
	pending, err := store.ContributionByID(f.ctx, f.db, second.ID)
	if err != nil || pending.State != "pending" || pending.ContractID != nil {
		t.Fatalf("other deposit affected: %+v %v", pending, err)
	}
	var claims, deposits int
	if err = f.db.QueryRow(f.ctx, "SELECT (SELECT count(*) FROM eve_delivery_claims),(SELECT count(*) FROM loan_pool_ledger WHERE contribution_id IS NOT NULL)").Scan(&claims, &deposits); err != nil || claims != 1 || deposits != 1 {
		t.Fatal(claims, deposits, err)
	}
}

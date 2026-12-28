package loan

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func TestCashEvidenceRequiresExplicitItemArray(t *testing.T) {
	c := Contract{Type: "item_exchange", Status: "finished", ItemsReady: true, Items: []byte("null"), IssuerID: 111, AcceptorID: 333, Price: "0", Reward: "100", Completed: time.Now().UTC().Format(time.RFC3339)}
	if cashMatches(c, cashParty{"character", 111}, cashParty{"character", 333}, 10000) {
		t.Fatal("JSON null treated as proof of a cash-only exchange")
	}
}

func TestDepositClaimsCannotBeReusedAcrossOwnersAndModules(t *testing.T) {
	const amount = int64(10000)
	f := newSingleCreditFixture(t, amount)
	lender := f.account()
	f.s.Characters = func(context.Context, string) ([]Character, error) { return []Character{{ID: 111}}, nil }
	setTestOfficers(f.s, Character{ID: 333, AccountID: f.manager})
	c := Contract{ID: 400, OwnerKind: "character", OwnerID: 111, Type: "item_exchange", Status: "finished", ItemsReady: true, Items: []byte("[]"), Price: "0", Reward: "100", IssuerID: 111, AcceptorID: 333}
	f.s.ReadContractTx = func(context.Context, pgx.Tx, string, string, int64, int64) (Contract, error) { return c, nil }
	f.s.Contracts = ContractAdapter{ClaimFunc: eve.ClaimDeliveryTx, FindCashFunc: func(context.Context, string, time.Time) ([]Contract, error) {
		return []Contract{c}, nil
	}}
	f.s.FindCashTx = func(context.Context, pgx.Tx, string, time.Time) ([]Contract, error) {
		return []Contract{c}, nil
	}
	deposit := func() store.Contribution {
		t.Helper()
		v, err := f.s.AddContribution(f.ctx, lender, ContributionInput{LenderKind: "personal", SourceCharacterID: 111, AmountMinor: amount})
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	first, second := deposit(), deposit()
	c.Title = depositMemo(first.ID)
	c.Completed = time.Now().UTC().Format(time.RFC3339Nano)
	if got, err := f.s.AutoVerifyContribution(f.ctx, lender, first.ID, first.Version); err != nil || got.State != "funded" {
		t.Fatalf("deposit: %v, %s", err, got.State)
	}
	c.OwnerID = 333
	// Even an apparently correct memo under another owner cannot bypass the claim.
	c.Title = depositMemo(second.ID)
	input := DepositInput{Version: second.Version, ContractKind: c.OwnerKind, ContractOwnerID: c.OwnerID, ContractID: c.ID}
	if _, err := f.s.VerifyContribution(f.ctx, lender, second.ID, input); !errors.Is(err, ErrConflict) {
		t.Fatalf("reused contract under another owner: %v", err)
	}
	tx, err := f.db.Begin(f.ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(f.ctx)
	for _, module := range []string{"welfare", "exchange", "loan"} {
		if err = eve.ClaimDeliveryTx(f.ctx, tx, c.ID, module, first.ID); !errors.Is(err, eve.ErrDeliveryClaimed) {
			t.Fatalf("reused deposit from %s: %v", module, err)
		}
	}
	summary, err := store.Summary(f.ctx, f.db, f.poolID)
	if err != nil || summary.FundedMinor != amount || summary.PendingMinor != amount || summary.CashMinor != 2*amount {
		t.Fatalf("deposit balances: %+v %v", summary, err)
	}
}

func TestRepaymentContractConsumedOnceAcrossOwners(t *testing.T) {
	const amount = int64(10000)
	f := newSingleCreditFixture(t, amount)
	borrower := f.account()
	c := f.application(borrower, amount)
	c, err := store.TransitionCase(f.ctx, f.db, c.ID, c.Version, "approved", f.manager, "")
	if err != nil {
		t.Fatal(err)
	}
	f.s.Characters = func(context.Context, string) ([]Character, error) { return []Character{{ID: 111}}, nil }
	setTestOfficers(f.s, Character{ID: 333, AccountID: f.manager})
	f.s.Contracts = ContractAdapter{ClaimFunc: eve.ClaimDeliveryTx}
	contract := Contract{OwnerKind: "character", Type: "item_exchange", Status: "finished", ItemsReady: true, Items: []byte("[]"), Price: "0", Reward: "100", Completed: time.Now().UTC().Format(time.RFC3339), IssuerID: 333, AcceptorID: 111}
	f.s.ReadContractTx = func(_ context.Context, _ pgx.Tx, _ string, _ string, owner, id int64) (Contract, error) {
		contract.OwnerID, contract.ID = owner, id
		return contract, nil
	}
	send := func(actor string, in PaymentInput, want error) {
		t.Helper()
		if _, err := f.s.createSharedPayment(f.ctx, actor, c.ID, in); !errors.Is(err, want) {
			t.Fatalf("payment %s owner %d contract %d: got %v, want %v", in.Kind, in.ContractOwnerID, in.ContractID, err, want)
		}
		var err error
		c, err = store.GetCase(f.ctx, f.db, c.ID)
		if err != nil {
			t.Fatal(err)
		}
	}
	send(f.manager, PaymentInput{Kind: "disbursement", Version: c.Version, ContractKind: "character", ContractOwnerID: 333, ContractID: 301}, nil)
	contract.IssuerID, contract.AcceptorID, contract.Reward = 111, 333, "50"
	in := PaymentInput{Kind: "repayment", Version: c.Version, ContractKind: "character", ContractOwnerID: 111, ContractID: 302, ExpectedMinor: amount / 2}
	send(borrower, in, nil)
	send(borrower, in, ErrConflict)
	in.Version = c.Version
	in.ContractOwnerID = 333
	send(f.manager, in, ErrConflict)
	if summary, err := store.Summary(f.ctx, f.db, f.poolID); err != nil || summary.CashMinor != amount/2 || c.State != "active" || c.Version != in.Version {
		t.Fatalf("duplicate changed balance or case: %+v, %s v%d, %v", summary, c.State, c.Version, err)
	}
	in.ContractID = 303
	send(f.manager, in, nil)
	if summary, err := store.Summary(f.ctx, f.db, f.poolID); err != nil || summary.CashMinor != amount || c.State != "settled" {
		t.Fatalf("distinct payment rejected: %+v, %s, %v", summary, c.State, err)
	}
}

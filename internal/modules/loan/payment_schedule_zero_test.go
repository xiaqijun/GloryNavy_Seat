package loan

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func TestPaymentClosesZeroValuePeriods(t *testing.T) {
	const principal = int64(100)
	f := newSingleCreditFixture(t, 10000)
	borrower, reviewer := f.account(), f.account()
	c := f.application(borrower, principal)
	if _, err := f.db.Exec(f.ctx, `UPDATE loan_cases SET installment_count=120, interval_days=1,
		interest_minor=0,total_due_minor=principal_minor WHERE id=$1`, c.ID); err != nil {
		t.Fatal(err)
	}
	c, err := store.TransitionCase(f.ctx, f.db, c.ID, c.Version, "approved", reviewer, "approved")
	if err != nil {
		t.Fatal(err)
	}
	f.s.Characters = func(context.Context, string) ([]Character, error) { return []Character{{ID: 111}}, nil }
	setTestOfficers(f.s, Character{ID: 333, AccountID: f.manager})
	f.s.Contracts = ContractAdapter{ClaimFunc: eve.ClaimDeliveryTx}
	f.s.ReadContractTx = func(_ context.Context, _ pgx.Tx, _ string, kind string, owner, id int64) (Contract, error) {
		recipient := int64(111)
		if owner == 111 {
			recipient = 333
		}
		return Contract{ID: id, OwnerKind: kind, OwnerID: owner, Type: "item_exchange", Status: "finished",
			ItemsReady: true, Items: []byte("[]"), Price: "0", Reward: "1", Completed: time.Now().UTC().Format(time.RFC3339),
			IssuerID: owner, AcceptorID: recipient}, nil
	}
	if _, err = f.s.CreatePayment(f.ctx, f.manager, c.ID, PaymentInput{Kind: "disbursement",
		Version: c.Version, ContractKind: "character", ContractOwnerID: 333, ContractID: 501}); err != nil {
		t.Fatal(err)
	}
	rows, err := store.Installments(f.ctx, f.db, c.ID)
	if err != nil || len(rows) != 120 {
		t.Fatalf("installments %d, %v", len(rows), err)
	}
	for _, row := range rows {
		if (row.State == "paid") != (row.PrincipalMinor+row.InterestMinor == 0) {
			t.Fatal("incorrect initial state for period", row.Sequence)
		}
	}
	// An older plan can still contain pending zero installments.
	if _, err = f.db.Exec(f.ctx, `UPDATE loan_installments SET state='pending' WHERE case_id=$1 AND sequence=1`, c.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = f.s.CreatePayment(f.ctx, borrower, c.ID, PaymentInput{Kind: "repayment", Version: c.Version + 1,
		ContractKind: "character", ContractOwnerID: 111, ContractID: 502, ExpectedMinor: principal}); err != nil {
		t.Fatal(err)
	}
	c, err = store.GetCase(f.ctx, f.db, c.ID)
	if err != nil || c.State != "settled" || c.SettledAt == nil || c.ReviewerID == nil || *c.ReviewerID != reviewer || c.ReviewNote != "approved" {
		t.Fatalf("borrower settlement failed or lost reviewer, state %s, %v", c.State, err)
	}
}

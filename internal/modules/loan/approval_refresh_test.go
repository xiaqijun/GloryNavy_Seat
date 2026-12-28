package loan

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/approval"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

// Read through a separate connection inside the callback. A refresh before
// commit would see the previous version, or no case at all on creation.
func TestLoanApprovalRefreshAfterCommit(t *testing.T) {
	f := newSingleCreditFixture(t, 10_000_000)
	borrower := f.account()
	f.credit(borrower, 100000, "active", 0)
	f.s.Characters = func(context.Context, string) ([]Character, error) { return []Character{{ID: 111}}, nil }
	if _, err := f.db.Exec(f.ctx, `UPDATE loan_pools SET config='{"min_principal_minor":100,"max_installments":12}' WHERE id=$1`, f.poolID); err != nil {
		t.Fatal(err)
	}
	projection := approval.NewProjection(f.db)
	refreshes := 0
	f.s.AfterCaseChange = func(ctx context.Context, id int64) {
		refreshes++
		if err := projection.RefreshItem(ctx, id, f.s.ApprovalCaseSnapshot); err != nil {
			t.Fatal(err)
		}
	}
	check := func(id int64, wantVersion int64, wantState string, wantCount int) {
		t.Helper()
		var state string
		var version int64
		err := f.db.QueryRow(f.ctx, `SELECT state,source_version FROM approval_items WHERE source='loan' AND source_id=$1`, id).Scan(&state, &version)
		if err != nil || version != wantVersion || state != wantState || refreshes != wantCount {
			t.Fatalf("got %s v%d after %d refreshes, want %s v%d after %d: %v", state, version, refreshes, wantState, wantVersion, wantCount, err)
		}
	}
	c, err := f.s.CreateApplication(f.ctx, borrower, ApplicationInput{PoolID: f.poolID, BorrowerCharacterID: 111, PrincipalMinor: 10000, InstallmentCount: 1, IntervalDays: 30})
	if err != nil {
		t.Fatal(err)
	}
	check(c.ID, 1, "submitted", 1)
	if _, err := f.s.Review(f.ctx, f.manager, c.ID, ReviewInput{Version: 1, State: "rejected"}); err != nil {
		t.Fatal(err)
	}
	check(c.ID, 2, "rejected", 2)
	if _, err := f.s.RevertReview(f.ctx, f.manager, c.ID, RevertReviewInput{Version: 2, Note: "reconsider"}); err != nil {
		t.Fatal(err)
	}
	check(c.ID, 3, "submitted", 3)
	if _, err := f.s.CancelApplication(f.ctx, borrower, c.ID, 3); err != nil {
		t.Fatal(err)
	}
	if _, err := f.s.CancelApplication(f.ctx, borrower, c.ID, 3); !errors.Is(err, ErrConflict) {
		t.Fatalf("repeat withdrawal: %v", err)
	}
	check(c.ID, 4, "cancelled", 4)

	// A zero-interest fixture makes two equal repayment contracts exact.
	c = f.application(borrower, 10000)
	if err := f.approve(c); err != nil {
		t.Fatal(err)
	}
	check(c.ID, 2, "approved", 5)
	setTestOfficers(f.s, Character{ID: 333, AccountID: f.manager})
	f.s.Contracts = ContractAdapter{ClaimFunc: eve.ClaimDeliveryTx}
	contract := Contract{OwnerKind: "character", OwnerID: 333, Type: "item_exchange", Status: "finished", ItemsReady: true, Items: []byte("[]"), Price: "0", Reward: "100", IssuerID: 333, AcceptorID: 111}
	f.s.ReadContractTx = func(context.Context, pgx.Tx, string, string, int64, int64) (Contract, error) {
		return contract, nil
	}
	pay := func(actor, kind string, version, amount int64) {
		t.Helper()
		contract.ID = 9000 + version
		contract.Completed = time.Now().UTC().Format(time.RFC3339Nano)
		_, err := f.s.CreatePayment(f.ctx, actor, c.ID, PaymentInput{Kind: kind, Version: version, ContractKind: "character", ContractOwnerID: 333, ContractID: contract.ID, ExpectedMinor: amount})
		if err != nil {
			t.Fatal(err)
		}
	}
	pay(f.manager, "disbursement", 2, 10000)
	check(c.ID, 3, "active", 6)
	contract.IssuerID, contract.AcceptorID, contract.Reward = 111, 333, "50"
	pay(borrower, "repayment", 3, 5000)
	check(c.ID, 4, "active", 7)
	pay(borrower, "repayment", 4, 5000)
	check(c.ID, 5, "settled", 8)

	var privatePool int64
	if err := f.db.QueryRow(f.ctx, `INSERT INTO loan_pools(lender_kind,lender_user_id,name,state,config,created_by)
		VALUES ('personal',$1,'Personal','open','{}',$1) RETURNING id`, f.manager).Scan(&privatePool); err != nil {
		t.Fatal(err)
	}
	private, err := store.CreateCase(f.ctx, f.db, publicID("LN"), privatePool, borrower, 111, 10000, 0, 0, 1, 30, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.s.CancelApplication(f.ctx, borrower, private.ID, private.Version); err != nil || refreshes != 8 {
		t.Fatalf("personal pool refreshes=%d err=%v", refreshes, err)
	}
}

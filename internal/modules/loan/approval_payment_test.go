package loan

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/approval"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

func TestLoanApprovalPaymentViews(t *testing.T) {
	f := newSingleCreditFixture(t, 10_000_000)
	borrower, officer, outside := f.account(), f.account(), f.account()
	f.s.CanManagePool = func(_ context.Context, user, kind string, corp int64) (bool, error) {
		return (user == officer || user == borrower) && kind == "corporation" && corp == 98000001, nil
	}
	f.credit(borrower, 100000, "active", 0)
	c := f.application(borrower, 100000)
	// The same officer is a borrower outside their management scope.
	var otherPool int64
	if err := f.db.QueryRow(f.ctx, `INSERT INTO loan_pools(lender_kind,corporation_id,name,state,config,created_by)
		VALUES ('corporation',98000002,'Other pool','open','{}',$1) RETURNING id`, f.manager).Scan(&otherPool); err != nil {
		t.Fatal(err)
	}
	other, err := store.CreateCase(f.ctx, f.db, publicID("LN"), otherPool, officer, 222, 100000, 0, 0, 1, 30, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	center := approval.NewService(func(_ context.Context, ids []string) (map[string]string, error) {
		names := map[string]string{}
		for _, id := range ids {
			names[id] = "nickname"
		}
		return names, nil
	}, f.db)
	center.Sources = []reviewqueue.Source{{
		ID: "loan", Access: f.s.ApprovalAccess, PeopleAuthorized: f.s.ApprovalPeopleAuthorized,
		QueryAuthorized: f.s.ApprovalQueueAuthorized, Detail: f.s.ApprovalDetail,
		Snapshot: f.s.ApprovalSnapshot, Decorate: f.s.ApprovalDecorate,
	}}
	opts, err := center.Context(f.ctx, officer)
	if err != nil || len(opts.Unavailable) != 0 || len(opts.People) != 1 || opts.People[0].ID != borrower || opts.People[0].Name != "nickname" {
		t.Fatalf("wrong applicant scope: %+v err=%v", opts, err)
	}
	projection := approval.NewProjection(f.db)
	refresh := func() {
		t.Helper()
		if err := projection.Reconcile(f.ctx, center.Sources); err != nil {
			t.Fatal(err)
		}
	}
	refresh()
	center.UseIndex = true
	if _, err := center.Detail(f.ctx, officer, "loan", strconv.FormatInt(other.ID, 10)); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("borrower access crossed management boundary: %v", err)
	}
	id := strconv.FormatInt(c.ID, 10)
	if _, err := center.Detail(f.ctx, outside, "loan", id); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("unrelated actor: %v", err)
	}
	if err := f.approve(c); err != nil {
		t.Fatal(err)
	}
	check := func(state string, actions ...string) {
		t.Helper()
		// Even a healthy index can predate a payment. The detail must already
		// reflect the new state, including a pending intent at the same version.
		latest, err := center.Detail(f.ctx, officer, "loan", id)
		if err != nil || latest.State != state || !slices.Equal(latest.Actions, actions) {
			t.Fatalf("live detail state=%s actions=%v, want %s %v err=%v", latest.State, latest.Actions, state, actions, err)
		}
		self, err := center.Detail(f.ctx, borrower, "loan", id)
		if err != nil || len(self.Actions) != 0 {
			t.Fatalf("self actions=%v err=%v", self.Actions, err)
		}
		refresh()
		for _, indexed := range []bool{false, true} {
			center.UseIndex = indexed
			filter := reviewqueue.Filter{View: "history", Kind: "loan", Status: state, Account: borrower, Corporation: "98000001", Mine: true}
			page, err := center.List(f.ctx, f.manager, filter, "")
			if err != nil || len(page.Unavailable) != 0 || len(page.Items) != 1 || page.Counts["history"] != 1 || page.Counts["fulfillment"] != 0 || page.Counts["pending"] != 0 {
				t.Fatalf("indexed=%v state=%s counts=%v unavailable=%v err=%v", indexed, state, page.Counts, page.Unavailable, err)
			}
			item := page.Items[0]
			var payload struct {
				ID        int64     `json:"id,string"`
				State     string    `json:"state"`
				Version   int64     `json:"version,string"`
				CreatedAt time.Time `json:"created_at"`
			}
			if err := json.Unmarshal(item.Payload, &payload); err != nil || !payload.CreatedAt.Equal(c.CreatedAt) || payload.ID != c.ID || payload.State != state ||
				payload.Version != item.Version || item.Version != latest.Version || item.Action != "review" || !slices.Equal(item.Actions, actions) {
				t.Fatalf("indexed=%v state=%s action=%s actions=%v version=%d err=%v", indexed, state, item.Action, item.Actions, item.Version, err)
			}
			page, err = center.List(f.ctx, officer, filter, "")
			if err != nil || len(page.Unavailable) != 0 || len(page.Items) != 0 || page.Counts["history"] != 0 {
				t.Fatalf("indexed=%v payment displaced reviewer err=%v", indexed, err)
			}
		}
	}
	check("approved", "revert_review")
	if _, err := store.CreatePayment(f.ctx, f.db, publicID("LNP"), c.ID, "disbursement", officer, borrower, 111, 100000, "character", 111, 987654, officer); err != nil {
		t.Fatal(err)
	}
	check("approved")
	// Synthetic states exercise the read model only. The payment flow tests
	// separately verify the actual balance changes and contract evidence.
	for _, state := range []string{"active", "active", "defaulted", "settled"} {
		if _, err := f.db.Exec(f.ctx, `UPDATE loan_cases SET state=$2,version=version+1,funded_at=now() WHERE id=$1`, c.ID, state); err != nil {
			t.Fatal(err)
		}
		if err := store.Audit(f.ctx, f.db, c.ID, officer, "payment_verified", nil, nil); err != nil {
			t.Fatal(err)
		}
		check(state)
	}
}

func TestLoanApprovalRevocationDuringDecision(t *testing.T) {
	f := newSingleCreditFixture(t, 10_000_000)
	borrower, officer := f.account(), f.account()
	f.credit(borrower, 100000, "active", 0)
	c := f.application(borrower, 100000)
	f.collateral(c, 50000, "proposed")
	cols, err := store.ListCollateral(f.ctx, f.db, c.ID)
	if err != nil || len(cols) != 1 {
		t.Fatal("missing collateral", err)
	}
	permitted := true
	f.s.CanManagePool = func(_ context.Context, user, kind string, corp int64) (bool, error) {
		return permitted && user == officer && kind == "corporation" && corp == 98000001, nil
	}
	f.s.LockAccounts = func(_ context.Context, _ pgx.Tx, _ []string) error {
		permitted = false
		return nil
	}
	_, err = f.s.Review(f.ctx, officer, c.ID, ReviewInput{State: "rejected", Version: c.Version})
	if !errors.Is(err, ErrForbidden) {
		t.Fatalf("review with revoked role: %v", err)
	}
	permitted = true
	_, err = f.s.DecideCollateral(f.ctx, officer, cols[0].ID, DecisionInput{State: "disputed", Version: cols[0].Version})
	if !errors.Is(err, ErrForbidden) {
		t.Fatalf("collateral with revoked role: %v", err)
	}
	stored, err := store.GetCase(f.ctx, f.db, c.ID)
	if err != nil || stored.State != "submitted" || stored.Version != c.Version {
		t.Fatalf("loan changed: %v", err)
	}
	col, err := store.GetCollateral(f.ctx, f.db, cols[0].ID)
	if err != nil || col.State != "proposed" || col.Version != cols[0].Version {
		t.Fatalf("collateral changed: %v", err)
	}
}

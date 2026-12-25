package loan

import (
	"context"
	"testing"

	"glorynavy.local/seat/internal/modules/approval"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

// Exercise the source query and the real indexed list against the same case.
// A loan awaiting disbursement is managed in lending, never in fulfillment.
func TestCorporationLoanApprovalParity(t *testing.T) {
	f := newSingleCreditFixture(t, 10_000_000)
	borrower, second := f.account(), f.account()
	f.s.CanManagePool = func(_ context.Context, user, kind string, corp int64) (bool, error) {
		return (user == second || user == borrower) && kind == "corporation" && corp == 98000001, nil
	}
	f.credit(borrower, 100000, "active", 0)
	c := f.application(borrower, 100000)
	center := approval.NewService(nil, f.db)
	center.Sources = []reviewqueue.Source{{
		ID: "loan", Access: f.s.ApprovalAccess, QueryAuthorized: f.s.ApprovalQueueAuthorized,
		Snapshot: f.s.ApprovalSnapshot, Decorate: f.s.ApprovalDecorate,
	}}
	projection := approval.NewProjection(f.db)
	refresh := func() {
		t.Helper()
		if err := projection.Reconcile(f.ctx, center.Sources); err != nil {
			t.Fatal(err)
		}
	}
	check := func(actor, view string, mine bool, pending, history int64, action string) {
		t.Helper()
		for _, indexed := range []bool{false, true} {
			center.UseIndex = indexed
			filter := reviewqueue.Filter{View: view, Kind: "loan", Mine: mine}
			page, err := center.List(f.ctx, actor, filter, "")
			if err != nil || len(page.Unavailable) != 0 {
				t.Fatalf("index=%v view=%s unavailable=%v err=%v", indexed, view, page.Unavailable, err)
			}
			if page.Counts["pending"] != pending || page.Counts["history"] != history || page.Counts["fulfillment"] != 0 {
				t.Errorf("index=%v view=%s mine=%v counts=%v want pending=%d history=%d fulfillment=0", indexed, view, mine, page.Counts, pending, history)
			}
			want := map[string]int64{"pending": pending, "history": history}[view]
			if int64(len(page.Items)) != want || (want == 1 && (page.Items[0].ID != c.ID || page.Items[0].Action != action)) {
				t.Errorf("index=%v view=%s mine=%v got %d items, want %d with action %q", indexed, view, mine, len(page.Items), want, action)
			}
		}
	}

	refresh()
	check(f.manager, "pending", false, 1, 0, "")
	check(borrower, "pending", false, 0, 0, "")
	if err := f.approve(c); err != nil {
		t.Fatal(err)
	}
	refresh()
	check(f.manager, "fulfillment", false, 0, 1, "")
	check(f.manager, "history", true, 0, 1, "review")
	check(second, "history", true, 0, 0, "")

	approved, err := store.GetCase(f.ctx, f.db, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.s.RevertReview(f.ctx, second, c.ID, RevertReviewInput{
		Version: approved.Version, Note: "recheck", ConfirmedNotDisbursed: true,
	}); err != nil {
		t.Fatal(err)
	}
	refresh()
	check(f.manager, "pending", false, 1, 1, "revert_review")
	check(f.manager, "history", false, 1, 1, "revert_review")
	check(f.manager, "history", true, 0, 0, "")
	check(second, "history", true, 1, 1, "revert_review")
	check(borrower, "pending", false, 0, 1, "")
	var reviews int
	if err := f.db.QueryRow(f.ctx, "SELECT count(*) FROM loan_audit WHERE case_id=$1 AND action IN ('review','revert_review')", c.ID).Scan(&reviews); err != nil || reviews != 2 {
		t.Fatalf("review audit after reversion: n=%d err=%v", reviews, err)
	}
}

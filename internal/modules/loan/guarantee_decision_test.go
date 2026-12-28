package loan

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func TestGuaranteeDecisionReviewWindow(t *testing.T) {
	f := newSingleCreditFixture(t, 1_000_000)
	actor := f.account()
	c := f.application(f.account(), 70_000)
	g := f.guarantee(c, actor, 70_000, "invited")
	h := Handler{Service: f.s, User: func(*http.Request) string { return actor }}
	check := func(parent, decision string, actionable bool) {
		t.Helper()
		w := httptest.NewRecorder()
		h.guarantees(w, httptest.NewRequest("GET", "/guarantees", nil))
		var response struct {
			Data struct {
				Items []store.AccountGuarantee `json:"items"`
			} `json:"data"`
		}
		if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &response) != nil || len(response.Data.Items) != 1 {
			t.Fatalf("invitation list: %d, %s", w.Code, w.Body)
		}
		item := response.Data.Items[0]
		if item.ID != g.ID || item.State != decision || item.CaseState != parent {
			t.Fatalf("wanted %s/%s, got %+v", parent, decision, item)
		}
		page, err := f.s.myRequests(f.ctx, actor, requestFilter{limit: 10})
		if err != nil || len(page.Guarantees) != 1 || page.Guarantees[0].CaseState != parent || page.Guarantees[0].State != decision {
			t.Fatalf("request center disagrees: %+v, %v", page.Guarantees, err)
		}
		keys, err := f.s.ReminderKeys(f.ctx, actor, "guarantee_pending", time.Now())
		if err != nil || (len(keys) == 1) != actionable {
			t.Fatalf("reminders: %v, %v", keys, err)
		}
	}
	check("submitted", "invited", true)
	rejected, err := f.s.Review(f.ctx, f.manager, c.ID, ReviewInput{State: "rejected", Version: c.Version})
	if err != nil {
		t.Fatal(err)
	}
	for _, decision := range []string{"accepted", "rejected"} {
		if _, err = f.s.DecideGuarantee(f.ctx, actor, g.ID, DecisionInput{State: decision, Version: g.Version}); err != ErrConflict {
			t.Fatalf("closed invitation allowed %s: %v", decision, err)
		}
	}
	check("rejected", "invited", false)
	if _, err = f.s.RevertReview(f.ctx, f.manager, c.ID, RevertReviewInput{Version: rejected.Version, Note: "wrong rejection"}); err != nil {
		t.Fatal(err)
	}
	check("submitted", "invited", true)
	in := DecisionInput{State: "rejected", Version: g.Version}
	if _, err = f.s.DecideGuarantee(f.ctx, f.manager, g.ID, in); err != ErrForbidden {
		t.Fatalf("non-guarantor decision: %v", err)
	}
	// A decline does not require a fresh credit evaluation.
	if _, err = f.s.DecideGuarantee(f.ctx, actor, g.ID, in); err != nil {
		t.Fatal(err)
	}
	if _, err = f.s.DecideGuarantee(f.ctx, actor, g.ID, in); err != ErrConflict {
		t.Fatalf("repeated decline: %v", err)
	}
	check("submitted", "rejected", false)
	var count int
	if err = f.db.QueryRow(f.ctx, `SELECT count(*) FROM loan_audit WHERE case_id=$1 AND action IN ('guarantee_rejected','guarantee_accepted')`, c.ID).Scan(&count); err != nil || count != 1 {
		t.Fatalf("decisions recorded: %d, %v", count, err)
	}
}

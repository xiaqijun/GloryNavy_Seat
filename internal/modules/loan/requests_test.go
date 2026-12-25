package loan

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func TestRequestFilters(t *testing.T) {
	for _, q := range []string{"limit=0", "limit=101", "limit=2&limit=1", "before=abc", "before=1.5.6", "before=1.2.3&before=3.2.1", "before=01.1.2", "lender_corporation_id=-1", strings.Repeat("lender_corporation_id=1&", 21), "account=someone", "limit=%ZZ"} {
		if _, err := parseRequestFilter(q); err != ErrInvalid {
			t.Fatalf("unexpected error for %q: %v", q, err)
		}
	}
	filter, err := parseRequestFilter("limit=1&before=1000000.2.3&lender_corporation_id=1&lender_corporation_id=1")
	if err != nil || len(filter.corporations) != 1 || filter.limit != 1 || filter.before == nil || requestCursor(*filter.before) != "1000000.2.3" {
		t.Fatalf("filter=%+v err=%v", filter, err)
	}
}

func TestRequestCenterPersonalSnapshot(t *testing.T) {
	f := newSingleCreditFixture(t, 1_000_000)
	user, other := f.account(), f.account()
	f.credit(user, 1_000_000, "active", 0)
	c := f.application(user, 1_200_001)
	foreign := f.application(other, 1_000_000)
	// Same time and numeric ID across three sources stress the cursor tiebreaker.
	g := f.guarantee(foreign, user, 10_000, "accepted")
	f.guarantee(c, other, 20_000, "invited")
	f.collateral(c, 30_000, "proposed")
	dep, err := store.AddContribution(f.ctx, f.db, f.poolID, user, "personal", 111, 0, 50000)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.AddContribution(f.ctx, f.db, f.poolID, other, "personal", 333, 0, 30000); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"loan_cases", "loan_contributions", "loan_guarantees"} {
		if _, err = f.db.Exec(f.ctx, "UPDATE "+table+" SET created_at='2026-01-01 01:02:03.456789Z'"); err != nil {
			t.Fatal(err)
		}
	}
	f.s.Contracts = ContractAdapter{FindCashFunc: func(context.Context, string, time.Time) ([]Contract, error) {
		t.Fatal("list must not discover or verify deposits")
		return nil, nil
	}}
	f.s.Characters = func(context.Context, string) ([]Character, error) { return []Character{{ID: 111}}, nil }
	namesCalls := 0
	f.s.CharacterNames = func(context.Context, []int64) (map[int64]string, error) {
		namesCalls++
		return map[int64]string{111: "Pilot A", 222: "Pilot B"}, nil
	}
	f.s.CanManagePool = func(_ context.Context, actor, kind string, id int64) (bool, error) {
		return actor == user && kind == "corporation" && id == 101, nil
	}
	actor := user
	h := Handler{Service: f.s, User: func(*http.Request) string { return actor }}
	router := chi.NewRouter()
	for _, r := range h.Module().Routes {
		if r.Path == "/requests" && (r.Method != "GET" || r.Permission != "loan.self") {
			t.Fatal("wrong method or permission")
		}
		router.Method(r.Method, r.Path, r.Handler)
	}
	get := func(query string) requestPage {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest("GET", "/requests?"+query, nil))
		var body struct {
			Data requestPage `json:"data"`
		}
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &body) != nil {
			t.Fatalf("status=%d %s", w.Code, w.Body.String())
		}
		p := body.Data
		if p.Cases == nil || p.Guarantees == nil || p.Contributions == nil || p.LenderCorporations == nil {
			t.Fatal("empty collections must be arrays")
		}
		return p
	}
	p := get("lender_corporation_id=101&lender_corporation_id=102")
	if namesCalls != 1 || len(p.Cases) != 1 || len(p.Guarantees) != 1 || len(p.Contributions) != 1 || p.NextBefore != "" {
		t.Fatalf("unexpected page: %+v", p)
	}
	if len(p.LenderCorporations) != 1 || p.LenderCorporations[0] != "101" {
		t.Fatal("unscoped lending permissions")
	}
	if p.AvailableCreditMinor == nil || *p.AvailableCreditMinor != 990_000 || p.Cases[0].BorrowerCharacterName != "Pilot A" || p.Guarantees[0].GuarantorCharacterName != "Pilot B" || p.Guarantees[0].BorrowerCharacterName != "Pilot A" || p.Contributions[0].SourceCharacterName != "Pilot A" {
		t.Fatal("wrong available credit or names")
	}
	detail, err := f.s.caseSecurity(f.ctx, f.db, c, 0)
	row := p.Cases[0]
	if err != nil || row.SecurityGapMinor == nil || *row.SecurityGapMinor != 160_001 || *row.SecurityGapMinor != detail.UnallocatedMinor || !row.SecurityPending || row.CollateralPending {
		t.Fatalf("case=%+v security=%+v err=%v", row, detail, err)
	}
	cursor := ""
	seen := map[string]bool{}
	for i := 0; i < 3; i++ {
		query := "limit=1"
		if cursor != "" {
			query += "&before=" + cursor
		}
		sub := get(query)
		if len(sub.Cases)+len(sub.Contributions)+len(sub.Guarantees) != 1 {
			t.Fatal("expected one row per page")
		}
		for _, v := range sub.Cases {
			seen[fmt.Sprint("case", v.ID)] = true
		}
		for _, v := range sub.Guarantees {
			seen[fmt.Sprint("guarantee", v.ID)] = true
		}
		for _, v := range sub.Contributions {
			seen[fmt.Sprint("deposit", v.ID)] = true
		}
		cursor = sub.NextBefore
		if (cursor == "") != (i == 2) {
			t.Fatalf("bad cursor after page %d: %s", i, cursor)
		}
	}
	if !seen[fmt.Sprint("case", c.ID)] || !seen[fmt.Sprint("guarantee", g.ID)] || !seen[fmt.Sprint("deposit", dep.ID)] {
		t.Fatalf("pagination lost a record %v", seen)
	}
	stored, err := store.ContributionByID(f.ctx, f.db, dep.ID)
	if err != nil || stored.Version != dep.Version || stored.State != "pending" {
		t.Fatal("polling mutated deposit")
	}
	actor = f.manager
	p = get("lender_corporation_id=101")
	if len(p.Cases)+len(p.Contributions)+len(p.Guarantees)+len(p.LenderCorporations) != 0 || p.AvailableCreditMinor != nil {
		t.Fatal("administrator saw another member's data")
	}
	actor = other
	p = get("")
	if p.AvailableCreditMinor != nil || len(p.Cases) != 1 || p.Cases[0].SecurityGapMinor != nil {
		t.Fatal("missing credit must not be zero")
	}
	actor = user
	if _, err = f.s.CancelContribution(f.ctx, user, dep.ID, dep.Version); err != nil {
		t.Fatal(err)
	}
	p = get("")
	if p.Contributions[0].State != "cancelled" || !p.Contributions[0].UpdatedAt.After(dep.CreatedAt.Add(-time.Second)) {
		t.Fatal("missing cancellation or timestamp")
	}
}

func TestRequestCenterCollateralPending(t *testing.T) {
	f := newAutoSecurityFixture(t)
	v, err := store.InsertCollateralRequest(f.ctx, f.db, store.CollateralRequest{
		PublicID: publicID("LNC"), CaseID: f.c.ID, SourceCharacterID: 111, RecipientCharacterID: 333,
		Selections: json.RawMessage("[]"), Items: json.RawMessage("[]"), ObservedAt: time.Now(), CoverageMinor: 50_000_000_000, ValuationMinor: 100_000_000_000,
	})
	if err != nil {
		t.Fatal(err)
	}
	get := func() store.RequestCase {
		t.Helper()
		p, err := f.s.myRequests(f.ctx, f.borrower, requestFilter{limit: 100})
		if err != nil || len(p.Cases) != 1 {
			t.Fatalf("cases=%+v err=%v", p.Cases, err)
		}
		return p.Cases[0]
	}
	c := get()
	if !c.CollateralPending || c.SecurityGapMinor == nil || *c.SecurityGapMinor != 150_000_000_000 {
		t.Fatalf("awaiting delivery: %+v", c)
	}
	if _, err = f.db.Exec(f.ctx, "UPDATE loan_collateral_requests SET coverage_minor=0,valuation_minor=0 WHERE id=$1", v.ID); err != nil {
		t.Fatal(err)
	}
	if row := get(); !row.CollateralPending || row.SecurityGapMinor != nil {
		t.Fatal("legacy pledge must not invite another allocation")
	}
	if _, err = f.db.Exec(f.ctx, "UPDATE loan_collateral_requests SET state='cancelled' WHERE id=$1", v.ID); err != nil {
		t.Fatal(err)
	}
	if row := get(); row.CollateralPending || row.SecurityGapMinor == nil || *row.SecurityGapMinor != 200_000_000_000 {
		t.Fatal("cancelled delivery must release gap")
	}
}

func TestRequestCenterGuaranteeReviewStates(t *testing.T) {
	f := newSingleCreditFixture(t, 1_000_000)
	actor := f.account()
	c := f.application(f.account(), 70_000)
	g := f.guarantee(c, actor, 70_000, "invited")
	h := Handler{Service: f.s, User: func(*http.Request) string { return actor }}
	check := func(want string) {
		t.Helper()
		w := httptest.NewRecorder()
		h.requests(w, httptest.NewRequest("GET", "/requests", nil))
		var payload struct {
			Data struct {
				Guarantees []struct {
					ID      int64     `json:"id,string"`
					Version int64     `json:"version"`
					State   string    `json:"state"`
					Parent  string    `json:"case_state"`
					Updated time.Time `json:"updated_at"`
				} `json:"guarantees"`
			} `json:"data"`
		}
		if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &payload) != nil || len(payload.Data.Guarantees) != 1 {
			t.Fatalf("request page: %d", w.Code)
		}
		row := payload.Data.Guarantees[0]
		var updated time.Time
		if err := f.db.QueryRow(f.ctx, "SELECT updated_at FROM loan_cases WHERE id=$1", c.ID).Scan(&updated); err != nil {
			t.Fatal(err)
		}
		if row.ID != g.ID || row.Version != g.Version || row.State != "invited" || row.Parent != want || row.Updated.Before(updated) {
			t.Fatalf("expected original invitation for %q loan, got %+v", want, row)
		}
	}
	check(c.State)
	rejected, err := f.s.Review(f.ctx, f.manager, c.ID, ReviewInput{State: "rejected", Version: c.Version})
	if err != nil {
		t.Fatal(err)
	}
	check("rejected")
	if _, err = f.s.DecideGuarantee(f.ctx, actor, g.ID, DecisionInput{State: "accepted", Version: g.Version}); err != ErrConflict {
		t.Fatalf("expected stale invitation to refuse acceptance: %v", err)
	}
	if _, err = f.s.RevertReview(f.ctx, f.manager, c.ID, RevertReviewInput{Version: rejected.Version, Note: "wrong rejection"}); err != nil {
		t.Fatal(err)
	}
	check("submitted")
}

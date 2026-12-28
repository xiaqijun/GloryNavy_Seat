package app

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"glorynavy.local/seat/internal/httpapi"
	"glorynavy.local/seat/internal/modules/access"
	"glorynavy.local/seat/internal/modules/community"
)

// Exercise the protected member routes, real role directory, EVE snapshots,
// delivery claims and ledger together. No external services or workers run.
func TestLoanPaymentMemberHTTP(t *testing.T) {
	ctx := t.Context()
	f := newCleanupFixture(t)
	const origin = "https://example.com"
	type login struct{ token, csrf, id string }
	sign := func(id int64) login {
		t.Helper()
		token, s := f.sign(t, id)
		f.facts(t, id, 10)
		if _, err := community.New(f.pool).Update(ctx, s.UserID, fmt.Sprint(990000+id), fmt.Sprint("Pilot", id), "0"); err != nil {
			t.Fatal(err)
		}
		return login{token, s.CSRFToken, s.UserID}
	}
	officer, borrower, other := sign(101), sign(202), sign(303)
	f.exec(t, `UPDATE identity_corporation_cleanup SET corporation_ids=ARRAY[10]::bigint[],enabled=true,next_run_at=now()+interval '7 days'`)
	f.exec(t, `UPDATE eve_credentials SET scopes=array_append(scopes,'esi-contracts.read_character_contracts.v1')`)
	role, err := f.acl.SaveRole(ctx, "test", access.Role{ID: "01994763-4111-7000-8000-333333333333", Name: "Loan officer", Grants: []access.Grant{{Permission: "corporation.loan", Corporations: access.EntityIDs{10}}}})
	if err != nil {
		t.Fatal(err)
	}
	assign := func(on bool) {
		t.Helper()
		if err := f.acl.Assign(ctx, "test", officer.id, role.ID, on); err != nil {
			t.Fatal(err)
		}
	}
	assign(true)
	f.exec(t, `INSERT INTO loan_pools(lender_kind,corporation_id,name,state,config,created_by,is_shared)
    VALUES('corporation',10,'Test','open','{"max_installments":120,"min_principal_minor":100,"max_principal_minor":9007199254740900,"collateral_haircut_bps":7000}',$1,true)`, officer.id)
	f.exec(t, `INSERT INTO loan_pool_ledger(pool_id,delta_minor,kind,actor_id)
    SELECT id,20000,'admin_deposit',$1 FROM loan_pools WHERE is_shared`, officer.id)
	f.exec(t, `INSERT INTO loan_cases(public_id,pool_id,borrower_account_id,borrower_character_id,principal_minor,interest_minor,total_due_minor,installment_count,interval_days,first_due_at,state,created_at,reviewer_id,review_note)
    SELECT 'CASE-TEST',id,$1,202,10000,123,10123,2,30,now()+interval '30 days','approved',now()-interval '2 days',$2,'approved by reviewer' FROM loan_pools WHERE is_shared`, borrower.id, other.id)
	id := f.scalar(t, `SELECT id FROM loan_cases WHERE public_id='CASE-TEST'`)
	route := fmt.Sprintf("/api/v1/loan/cases/%d", id)
	// Each side sees the same repayment under a distinct authorized cache owner.
	f.exec(t, `INSERT INTO eve_contracts(owner_kind,owner_id,contract_id,source_character_id,source_generation,contract_type,status,payload)
    SELECT 'character',v.owner,v.cid,v.owner,1,'item_exchange','finished',
      jsonb_build_object('title','','issuer_id',v.payer,'assignee_id',v.payee,'acceptor_id',v.payee,
       'reward',v.isk,'price',0,'date_completed',now()-v.hours*interval '1 hour')
    FROM (VALUES(101,801,101,202,100,10),(202,802,202,101,40,8),(101,802,202,101,40,8),
    (101,803,202,101,61.23,7),(202,804,202,101,61.24,6),(202,805,202,101,40,20)) v(owner,cid,payer,payee,isk,hours)`)
	f.exec(t, `INSERT INTO eve_contract_details(owner_kind,owner_id,contract_id,part,target_id,source_character_id,generation,state)
    SELECT c.owner_kind,c.owner_id,c.contract_id,'items',t.id,c.owner_id,t.generation,'ready'
    FROM eve_contracts c JOIN eve_sync_targets t ON t.character_id=c.owner_id AND t.resource='profile'`)
	app, err := New(f.pool, slog.New(slog.NewTextHandler(io.Discard, nil)), "test", strings.Fields(stageModules), AuthConfig{Origin: origin})
	if err != nil {
		t.Fatal(err)
	}
	call := func(u login, body string, want int) map[string]any {
		t.Helper()
		method, url := http.MethodGet, route
		if body != "" {
			method, url = http.MethodPost, route+"/payments"
		}
		r := httptest.NewRequest(method, url, bytes.NewBufferString(body))
		r.Header.Set("Origin", origin)
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-CSRF-Token", u.csrf)
		if u.token != "" {
			r.AddCookie(&http.Cookie{Name: httpapi.SessionCookie, Value: u.token})
		}
		w := httptest.NewRecorder()
		app.ServeHTTP(w, r)
		var res struct {
			Data  map[string]any
			Error struct{ Code string }
		}
		if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
			t.Fatalf("response %d: %v", w.Code, err)
		}
		if w.Code != want {
			t.Fatalf("%s %s: got %d (%s), want %d", method, url, w.Code, res.Error.Code, want)
		}
		return res.Data
	}
	payment := func(kind string, version, owner, contract, minor int) string {
		return fmt.Sprintf(`{"kind":%q,"version":%d,"contract_kind":"character","contract_owner_id":%d,"contract_id":%d,"expected_minor":%d}`, kind, version, owner, contract, minor)
	}
	check := func(u login, canFund, canPay bool, n int) {
		t.Helper()
		data := call(u, "", 200)
		c, ok := data["case"].(map[string]any)
		if !ok || c["reviewer_id"] != other.id || c["review_note"] != "approved by reviewer" {
			t.Fatal("payment changed the original review")
		}
		if data["can_review_collateral"] != (u.id == officer.id && n == 0) {
			t.Error("collateral authorization did not follow operator and state")
		}
		start, present := data["repayment_not_before"].(string)
		if present != canPay || present && f.scalar(t, `SELECT count(*) FROM loan_payment_intents WHERE case_id=$1 AND kind='disbursement'
			AND (evidence->>'Completed')::timestamptz=$2::text::timestamptz`, id, start) != 1 {
			t.Error("repayment date must match the actual disbursement")
		}
		if data["can_disburse"] != canFund || data["can_repay"] != canPay || data["payment_officer_unavailable"] != false {
			t.Errorf("payment controls %v/%v, want %v/%v", data["can_disburse"], data["can_repay"], canFund, canPay)
		}
		if canFund || canPay {
			choices, ok := data["payment_officers"].([]any)
			found := false
			for _, item := range choices {
				entry, valid := item.(map[string]any)
				if !valid || len(entry) != 3 || entry["id"] == "202" || entry["account_id"] != nil || entry["name"] == nil || entry["is_main"] == nil {
					t.Fatal("invalid payment officer projection")
				}
				found = found || entry["id"] == "101"
			}
			if !ok || !found {
				t.Fatal("eligible officer missing from payment choices")
			}
		} else if _, exposed := data["payment_officers"]; exposed {
			t.Fatal("unavailable action exposed officer list")
		}
		rows, ok := data["payments"].([]any)
		if !ok || len(rows) != n {
			t.Fatalf("verified payment count %d, want %d", len(rows), n)
		}
		for i, row := range rows {
			summary, ok := row.(map[string]any)
			if !ok || len(summary) != 3 || summary["contract_id"] != fmt.Sprint(800+n-i) ||
				summary["kind"] != []string{"disbursement", "repayment", "repayment"}[n-i-1] ||
				summary["expected_minor"] != []float64{10000, 4000, 6123}[n-i-1] {
				t.Fatalf("unexpected payment summary at position %d", i)
			}
		}
	}
	balance := func(want, n int) {
		t.Helper()
		if got := f.scalar(t, "SELECT sum(delta_minor) FROM loan_pool_ledger"); got != want {
			t.Fatalf("pool %d, want %d", got, want)
		}
		for _, q := range []string{"SELECT count(*) FROM loan_payment_intents WHERE state='verified'", "SELECT count(*) FROM eve_delivery_claims WHERE module='loan'", "SELECT count(*) FROM loan_pool_ledger WHERE payment_id IS NOT NULL"} {
			if got := f.scalar(t, q); got != n {
				t.Fatalf("%s: %d, want %d", q, got, n)
			}
		}
	}
	verify := func(u login, input, kind, contract string, minor int) {
		t.Helper()
		r := call(u, input, 200)
		if r["state"] != "verified" || r["kind"] != kind || r["contract_id"] != contract || r["case_id"] != fmt.Sprint(id) || r["expected_minor"] != float64(minor) || r["contract_kind"] != "character" {
			t.Fatal("invalid payment receipt")
		}
		for _, key := range []string{"payer_account_id", "recipient_account_id"} {
			if v, present := r[key]; !present || (v != nil && v != u.id) {
				t.Fatalf("invalid payment receipt account field %s", key)
			}
		}
	}
	// The member form supplies the amount for repayments only.
	fund := `{"kind":"disbursement","version":1,"contract_kind":"character","contract_owner_id":101,"contract_id":801}`
	call(login{}, fund, 401)
	call(login{token: officer.token}, fund, 403)
	call(other, fund, 403)
	call(borrower, fund, 403)
	check(borrower, false, false, 0)
	check(officer, true, false, 0)
	assign(false)
	// A revoked manager cannot infer the officer directory or current version.
	call(officer, fund, 403)
	call(officer, payment("disbursement", 99, 101, 801, 10000), 403)
	// Another officer can still operate the pool, but the former officer
	// must not be able to submit a payment from the previously open view.
	if err := f.acl.Assign(ctx, "test", other.id, role.ID, true); err != nil {
		t.Fatal(err)
	}
	call(officer, fund, 403)
	balance(20000, 0)
	assign(true)
	verify(officer, fund, "disbursement", "801", 10000)
	call(officer, fund, 409)
	balance(10000, 1)
	check(borrower, false, true, 1)
	call(borrower, payment("repayment", 2, 202, 805, 4000), 409)
	balance(10000, 1)
	assign(false)
	if err := f.acl.Assign(ctx, "test", other.id, role.ID, false); err != nil {
		t.Fatal(err)
	}
	if d := call(borrower, "", 200); d["can_repay"] != false || d["payment_officer_unavailable"] != true {
		t.Fatal("borrower was not shown missing officer")
	}
	call(borrower, payment("repayment", 2, 202, 802, 4000), 409)
	balance(10000, 1)
	assign(true)
	verify(borrower, payment("repayment", 2, 202, 802, 4000), "repayment", "802", 4000)
	call(officer, payment("repayment", 3, 101, 802, 4000), 409)
	call(borrower, payment("repayment", 3, 202, 804, 6124), 409)
	balance(14000, 2)
	check(officer, false, true, 2)
	verify(officer, payment("repayment", 3, 101, 803, 6123), "repayment", "803", 6123)
	balance(20123, 3)
	if f.scalar(t, `SELECT count(*) FROM loan_audit WHERE case_id=$1 AND action='payment_verified' AND actor_id=$2`, id, officer.id) != 2 ||
		f.scalar(t, `SELECT count(*) FROM loan_audit WHERE case_id=$1 AND action='payment_verified' AND actor_id=$2`, id, borrower.id) != 1 {
		t.Fatal("payment audit must preserve actual operators")
	}
	check(borrower, false, false, 3)
	if f.scalar(t, `SELECT count(*) FROM loan_cases WHERE id=$1 AND state='settled' AND version=4`, id) != 1 ||
		f.scalar(t, `SELECT count(*) FROM loan_installments WHERE case_id=$1 AND paid_principal_minor=principal_minor AND paid_interest_minor=interest_minor`, id) != 2 {
		t.Fatal("settlement did not close both installments")
	}
}

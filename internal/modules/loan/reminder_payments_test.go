package loan

import (
	"fmt"
	"testing"
	"time"

	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func TestPaymentReminderEligibility(t *testing.T) {
	f := newSingleCreditFixture(t, 1_000_000)
	borrower := f.account()
	c := f.application(borrower, 10_000)
	since := time.Now().Add(-time.Hour)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := f.db.Exec(f.ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	// Check both the live recipient and an old key retained by a prior scan.
	funding := func(want int) {
		t.Helper()
		keys, err := f.s.FundingReminderKeys(f.ctx, f.manager, since)
		if err != nil || len(keys) != want {
			t.Fatalf("funding keys %v, want %d, err %v", keys, want, err)
		}
		items, err := store.ReminderDetails(f.ctx, f.db, "loan_funding", []string{fmt.Sprint(c.ID)})
		if err != nil || len(items) != want {
			t.Fatalf("funding details %d, want %d, err %v", len(items), want, err)
		}
	}
	exec(`UPDATE loan_cases SET state='approved' WHERE id=$1`, c.ID)
	funding(1)
	exec(`UPDATE loan_pools SET is_shared=false WHERE id=$1`, f.poolID)
	funding(0)
	exec(`UPDATE loan_pools SET is_shared=true WHERE id=$1`, f.poolID)
	exec(`UPDATE loan_cases SET state='funding' WHERE id=$1`, c.ID)
	funding(0)
	exec(`UPDATE loan_cases SET state='approved',funded_at=now() WHERE id=$1`, c.ID)
	funding(0)
	exec(`UPDATE loan_cases SET funded_at=NULL WHERE id=$1`, c.ID)
	exec(`INSERT INTO loan_collateral_requests(public_id,case_id,source_character_id,recipient_character_id,selections,items,observed_at)
		VALUES('test-payment',$1,111,333,'[]','[]',now())`, c.ID)
	funding(0)
	exec(`UPDATE loan_collateral_requests SET state='cancelled' WHERE case_id=$1`, c.ID)
	funding(1)
	f.collateral(c, 10000, "proposed")
	funding(0)
	exec(`UPDATE loan_collateral SET state='held' WHERE case_id=$1`, c.ID)
	funding(1)
	if _, err := store.CreatePayment(f.ctx, f.db, publicID("LNP"), c.ID, "disbursement", f.manager, borrower, 111, c.PrincipalMinor, "character", 111, 201, f.manager); err != nil {
		t.Fatal(err)
	}
	funding(0)

	exec(`UPDATE loan_cases SET state='active',funded_at=now() WHERE id=$1`, c.ID)
	exec(`INSERT INTO loan_installments(case_id,sequence,due_at,principal_minor,interest_minor,paid_principal_minor,state)
		VALUES($1,1,now()+interval '1 day',10000,100,10000,'partial')`, c.ID)
	check := func(kind, key string, want int) string {
		t.Helper()
		keys, err := f.s.ReminderKeys(f.ctx, borrower, kind, since)
		if err != nil || len(keys) != want {
			t.Fatalf("%s keys %v, want %d, err %v", kind, keys, want, err)
		}
		if key == "" {
			key = keys[0]
		}
		items, err := store.ReminderDetails(f.ctx, f.db, kind, []string{key})
		if err != nil || len(items) != want {
			t.Fatalf("%s details %d, want %d, err %v", kind, len(items), want, err)
		}
		return key
	}
	key := check("loan_due", "", 1)
	check("loan_overdue", key, 0)
	exec(`UPDATE loan_installments SET paid_interest_minor=100 WHERE case_id=$1`, c.ID)
	check("loan_due", key, 0)
	exec(`UPDATE loan_installments SET paid_interest_minor=50,due_at=now()-interval '1 day' WHERE case_id=$1`, c.ID)
	exec(`UPDATE loan_cases SET state='defaulted' WHERE id=$1`, c.ID)
	key = check("loan_overdue", "", 1)
	check("loan_due", key, 0)
	exec(`UPDATE loan_cases SET state='settled' WHERE id=$1`, c.ID)
	check("loan_overdue", key, 0)
}

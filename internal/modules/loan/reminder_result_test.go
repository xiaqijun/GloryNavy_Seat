package loan

import (
	"fmt"
	"testing"
	"time"

	"glorynavy.local/seat/internal/modules/loan/internal/store"
	"glorynavy.local/seat/internal/platform/remindermessage"
)

func TestLoanResultDisbursementWindow(t *testing.T) {
	f := newSingleCreditFixture(t, 1_000_000)
	borrower := f.account()
	c := f.application(borrower, 10_000)
	// The dated contract completed before notifications were enabled. Its
	// verification is the actual progress event, not a later partial payment.
	funded := time.Now().UTC().Truncate(time.Minute).Add(-4 * time.Hour)
	verified := funded.Add(2 * time.Hour)
	partial := verified.Add(time.Hour)
	if _, err := f.db.Exec(f.ctx, `UPDATE loan_cases SET state='active',funded_at=$2,updated_at=$3 WHERE id=$1`, c.ID, funded, partial); err != nil {
		t.Fatal(err)
	}
	check := func(account string, since time.Time, state string, at time.Time) {
		t.Helper()
		keys, err := f.s.ReminderKeys(f.ctx, account, "loan_result", since)
		if err != nil {
			t.Fatal(err)
		}
		items, err := f.s.ReminderDetails(f.ctx, account, "loan_result", since)
		if err != nil {
			t.Fatal(err)
		}
		if state == "" {
			if len(keys) != 0 || len(items) != 0 {
				t.Fatalf("unexpected loan result after %v: %v, %+v", since, keys, items)
			}
			return
		}
		if len(keys) != 1 || len(items) != 1 || keys[0] != fmt.Sprintf("%d:%s", c.ID, state) || items[0].Key != keys[0] {
			t.Fatalf("expected %s, got %v, %+v", state, keys, items)
		}
		for _, field := range items[0].Fields {
			if field.Label == "更新时间" && field.Value == remindermessage.Date(at) {
				return
			}
		}
		t.Fatalf("expected event time %s in %+v", at, items[0].Fields)
	}
	// Older records may have no verification time.
	check(borrower, funded, "active", funded)
	check(borrower, funded.Add(time.Minute), "", time.Time{})
	p, err := store.CreatePayment(f.ctx, f.db, publicID("LNP"), c.ID, "disbursement", f.manager, borrower, 111, c.PrincipalMinor, "character", 111, 201, f.manager)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.db.Exec(f.ctx, `UPDATE loan_payment_intents SET state='verified',verified_at=$2 WHERE id=$1`, p.ID, verified); err != nil {
		t.Fatal(err)
	}
	check(borrower, verified, "active", verified)
	check(f.manager, funded, "", time.Time{})
	check(borrower, verified.Add(time.Minute), "", time.Time{})
	check(borrower, partial, "", time.Time{})
	// The same window must still include a genuine change to settled.
	if _, err = f.db.Exec(f.ctx, `UPDATE loan_cases SET state='settled',settled_at=$2,updated_at=$2 WHERE id=$1`, c.ID, partial); err != nil {
		t.Fatal(err)
	}
	check(borrower, partial, "settled", partial)
}

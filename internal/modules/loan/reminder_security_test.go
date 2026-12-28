package loan

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func TestLoanSecurityReminderEligibility(t *testing.T) {
	f := newAutoSecurityFixture(t)
	g := f.guarantee(f.c, f.guarantor, 150_000_000_000, "invited")
	r, err := store.InsertCollateralRequest(f.ctx, f.db, store.CollateralRequest{
		PublicID: publicID("LNC"), CaseID: f.c.ID, SourceCharacterID: 111, RecipientCharacterID: 333,
		Selections: json.RawMessage("[]"), Items: json.RawMessage("[]"), ObservedAt: time.Now(),
		CoverageMinor: 50_000_000_000, ValuationMinor: 100_000_000_000,
	})
	if err != nil {
		t.Fatal(err)
	}
	since := time.Now().Add(-time.Hour)
	check := func(t *testing.T, account, kind, key string, eligible bool) {
		t.Helper()
		want := 0
		if eligible {
			want = 1
		}
		keys, err := f.s.ReminderKeys(f.ctx, account, kind, since)
		if err != nil || len(keys) != want || want == 1 && keys[0] != key {
			t.Errorf("%s candidates = %v, want %d (%v)", kind, keys, want, err)
		}
		// Replay a previously authorized key after the main case changed.
		details, err := store.ReminderDetails(f.ctx, f.db, kind, []string{key})
		if err != nil || len(details) != want {
			t.Errorf("%s details = %d, want %d (%v)", kind, len(details), want, err)
		}
	}
	for _, tc := range []struct {
		state, guarantee string
		notify, deliver  bool
	}{
		{"submitted", "invited", true, true},
		{"awaiting_acceptance", "invited", true, true},
		{"approved", "invited", false, true},
		{"funding", "invited", false, false},
		{"active", "invited", false, false},
		{"defaulted", "called", true, false},
		{"disputed", "disputed", true, false},
		{"settled", "called", false, false},
		{"rejected", "invited", false, false},
		{"cancelled", "invited", false, false},
	} {
		t.Run(tc.state, func(t *testing.T) {
			if _, err := f.db.Exec(f.ctx, "UPDATE loan_cases SET state=$2 WHERE id=$1", f.c.ID, tc.state); err != nil {
				t.Fatal(err)
			}
			if _, err := f.db.Exec(f.ctx, "UPDATE loan_guarantees SET state=$2 WHERE id=$1", g.ID, tc.guarantee); err != nil {
				t.Fatal(err)
			}
			check(t, f.guarantor, "guarantee_pending", fmt.Sprintf("%d:%s", g.ID, tc.guarantee), tc.notify)
			check(t, f.borrower, "collateral_pending", fmt.Sprint(r.ID), tc.deliver)
			for kind, other := range map[string]string{"guarantee_pending": f.borrower, "collateral_pending": f.guarantor} {
				details, err := f.s.ReminderDetails(f.ctx, other, kind, since)
				if err != nil || len(details) != 0 {
					t.Errorf("%s leaked to unrelated recipient (%v)", kind, err)
				}
			}
		})
	}
}

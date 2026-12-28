package loan

import "testing"

func TestRequestCenterApprovedCollateralPending(t *testing.T) {
	f := newAutoSecurityFixture(t)
	if _, err := f.s.CreateCollateralRequest(f.ctx, f.borrower, f.c.ID, f.input); err != nil {
		t.Fatal(err)
	}
	// The borrower can finish an existing delivery after approval, but cannot
	// invite new guarantors or start another pledge against the approved case.
	for _, state := range []string{"approved", "active", "settled", "rejected", "cancelled"} {
		if _, err := f.db.Exec(f.ctx, "UPDATE loan_cases SET state=$2 WHERE id=$1", f.c.ID, state); err != nil {
			t.Fatal(err)
		}
		page, err := f.s.myRequests(f.ctx, f.borrower, requestFilter{limit: 10})
		if err != nil || len(page.Cases) != 1 {
			t.Fatalf("%s: cases=%d err=%v", state, len(page.Cases), err)
		}
		c := page.Cases[0]
		if c.CollateralPending != (state == "approved") || c.SecurityPending || c.SecurityGapMinor != nil {
			t.Errorf("%s: pending delivery=%t guarantee=%t gap=%v", state, c.CollateralPending, c.SecurityPending, c.SecurityGapMinor)
		}
	}
}

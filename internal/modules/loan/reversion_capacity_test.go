package loan

import (
	"errors"
	"testing"
	"time"

	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

func TestRevertRejectedLoanRechecksEachGuarantor(t *testing.T) {
	f := newSingleCreditFixture(t, 1_000_000)
	first, second := f.account(), f.account()
	f.credit(first, 30_000, "active", 0)
	f.credit(second, 70_000, "active", 0)
	a := f.application(f.account(), 100_000)
	f.guarantee(a, first, 30_000, "accepted")
	g := f.guarantee(a, second, 70_000, "accepted")
	rejected, err := f.s.Review(f.ctx, f.manager, a.ID, ReviewInput{State: "rejected", Version: a.Version})
	if err != nil {
		t.Fatal(err)
	}
	b := f.application(f.account(), 70_000)
	invitation := f.guarantee(b, second, 70_000, "invited")
	if _, err = f.s.DecideGuarantee(f.ctx, second, invitation.ID, DecisionInput{State: "accepted", Version: invitation.Version}); err != nil {
		t.Fatal(err)
	}
	in := RevertReviewInput{Version: rejected.Version, Note: "review again"}
	if _, err = f.s.RevertReview(f.ctx, f.manager, a.ID, in); !errors.Is(err, ErrLimit) {
		t.Fatalf("overcommitted guarantor: %v", err)
	}
	current, err := store.GetCase(f.ctx, f.db, a.ID)
	if err != nil || current.State != "rejected" || current.Version != rejected.Version {
		t.Fatalf("failed reversion changed case: %+v %v", current, err)
	}
	var audits int
	if err = f.db.QueryRow(f.ctx, `SELECT count(*) FROM loan_audit WHERE case_id=$1 AND action='revert_review'`, a.ID).Scan(&audits); err != nil || audits != 0 {
		t.Fatalf("failed reversion audits: %d %v", audits, err)
	}
	if _, err = f.s.Review(f.ctx, f.manager, b.ID, ReviewInput{State: "rejected", Version: b.Version}); err != nil {
		t.Fatal(err)
	}
	restored, err := f.s.RevertReview(f.ctx, f.manager, a.ID, in)
	if err != nil || restored.State != "submitted" {
		t.Fatalf("exact remaining limits: %+v %v", restored, err)
	}
	unchanged, err := store.GetGuarantee(f.ctx, f.db, g.ID)
	if err != nil || unchanged.State != "accepted" || unchanged.Version != g.Version {
		t.Fatalf("guarantee changed: %+v %v", unchanged, err)
	}
}

func TestRevertRejectedLoanRequiresCurrentGuaranteeCredit(t *testing.T) {
	f := newSingleCreditFixture(t, 1_000_000)
	for _, state := range []string{"missing", "stale", "suspended", "invited"} {
		t.Run(state, func(t *testing.T) {
			guarantor := f.account()
			c := f.application(f.account(), 70_000)
			guarantee := "accepted"
			switch state {
			case "stale":
				f.credit(guarantor, 70_000, "active", 100*time.Hour)
			case "suspended":
				f.credit(guarantor, 70_000, "suspended", 0)
			case "invited":
				guarantee = "invited"
			}
			f.guarantee(c, guarantor, 70_000, guarantee)
			rejected, err := f.s.Review(f.ctx, f.manager, c.ID, ReviewInput{State: "rejected", Version: c.Version})
			if err != nil {
				t.Fatal(err)
			}
			_, err = f.s.RevertReview(f.ctx, f.manager, c.ID, RevertReviewInput{Version: rejected.Version, Note: "review again"})
			if state == "invited" {
				if err != nil {
					t.Fatalf("invitation reserves no credit: %v", err)
				}
			} else if !errors.Is(err, ErrRule) {
				t.Fatalf("invalid credit: %v", err)
			}
		})
	}
}

func TestRevertRejectedLoanRacesGuaranteeAcceptance(t *testing.T) {
	f := newSingleCreditFixture(t, 1_000_000)
	guarantor := f.account()
	f.credit(guarantor, 100_000, "active", 0)
	a := f.application(f.account(), 70_000)
	f.guarantee(a, guarantor, 70_000, "accepted")
	rejected, err := f.s.Review(f.ctx, f.manager, a.ID, ReviewInput{State: "rejected", Version: a.Version})
	if err != nil {
		t.Fatal(err)
	}
	b := f.guarantee(f.application(f.account(), 70_000), guarantor, 70_000, "invited")
	assertSingleCreditRace(t, func() error {
		_, err := f.s.RevertReview(f.ctx, f.manager, a.ID, RevertReviewInput{Version: rejected.Version, Note: "wrong rejection"})
		return err
	}, func() error {
		_, err := f.s.DecideGuarantee(f.ctx, guarantor, b.ID, DecisionInput{State: "accepted", Version: b.Version})
		return err
	}, ErrLimit)
	used, err := store.UsedResponsibility(f.ctx, f.db, guarantor)
	if err != nil || used != 70_000 {
		t.Fatalf("used: %d %v", used, err)
	}
}

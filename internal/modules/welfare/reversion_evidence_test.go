package welfare

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

// A voided title match need not have been selected for delivery. Once
// observed, it must still be accounted for if title lookup loses the row.
func TestReapprovalRechecksArchivedCandidates(t *testing.T) {
	for _, cancellation := range []bool{false, true} {
		name := "approval"
		if cancellation {
			name = "cancellation"
		}
		t.Run(name, func(t *testing.T) {
			ctx := context.Background()
			s, _ := fixture(t)
			setQuota(t, s, Config{})
			v := mustReversionCase(t, s, adminID, quotaApprove(quotaPending(t, s, 33801), 12000, 33801))
			old := eve.DeliveryContract{ID: 991, OwnerKind: "character", OwnerID: 123, Status: "deleted"}
			matches := []eve.DeliveryContract{old, {ID: 992, OwnerKind: "character", OwnerID: 123, Status: "cancelled"}}
			s.PaymentContracts = func(context.Context, pgx.Tx, string, int64, string, time.Time) ([]eve.DeliveryContract, error) {
				return matches, nil
			}
			var next Command
			if cancellation {
				req := mustReversionCase(t, s, userID, Command{Action: "request_cancel", ID: v.ID, Version: v.Version, RequestKey: key(33802), Note: "cancel"})
				v = mustReversionCase(t, s, adminID, Command{Action: "approve_cancel", ID: v.ID, Version: req.Version, RequestKey: key(33803), Note: "void", ConfirmedNotDelivered: true})
				next = Command{Action: "revert_cancel_review", ID: v.ID, Version: v.Version, RequestKey: key(33804), Note: "restore", ConfirmedNotDelivered: true}
			} else {
				v = mustReversionCase(t, s, adminID, Command{Action: "revert_approval", ID: v.ID, Version: v.Version, RequestKey: key(33803), Note: "reopen", ConfirmedNotDelivered: true})
				next = quotaApprove(v, 12000, 33804)
			}
			matches = matches[1:]
			var status string
			s.Contract = func(_ context.Context, _ pgx.Tx, actor, kind string, owner, id int64) (eve.DeliveryContract, error) {
				if actor != adminID || kind != old.OwnerKind || owner != old.OwnerID || id != old.ID {
					t.Fatalf("unexpected lookup %s %d %d", kind, owner, id)
				}
				if status == "" {
					return eve.DeliveryContract{}, pgx.ErrNoRows
				}
				latest := old
				latest.Status = status
				return latest, nil
			}
			for _, status = range []string{"", "outstanding", "finished", "unknown"} {
				if _, err := s.Execute(ctx, adminID, next); !errors.Is(err, ErrCancellationPayment) {
					t.Fatalf("missing or active evidence %q: %v", status, err)
				}
				got, err := store.Read(ctx, s.Pool, v.ID)
				if err != nil || got.Version != v.Version || got.State != v.State {
					t.Fatalf("blocked transition changed case: %s %d %v", got.State, got.Version, err)
				}
			}
			status = "deleted"
			restored := mustReversionCase(t, s, adminID, next)
			if restored.Version != v.Version+1 {
				t.Fatalf("version %d after recovery", restored.Version)
			}
			if !cancellation {
				// A second rollback must not hide the first archived contract.
				again := mustReversionCase(t, s, adminID, Command{Action: "revert_approval", ID: v.ID, Version: restored.Version, RequestKey: key(33805), Note: "reopen again", ConfirmedNotDelivered: true})
				status = "finished"
				if _, err := s.Execute(ctx, adminID, quotaApprove(again, 12000, 33806)); !errors.Is(err, ErrCancellationPayment) {
					t.Fatalf("previous approval evidence lost: %v", err)
				}
			}
		})
	}
}

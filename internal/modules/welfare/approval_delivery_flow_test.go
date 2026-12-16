package welfare

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/approval"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

// Keep one loss through every decision. A reverted or rejected payment must
// disappear from fulfillment on both the source and the central index.
func TestLossApprovalQueueThroughDelivery(t *testing.T) {
	s, _ := fixture(t)
	ctx := t.Context()
	s.Corporations = func(_ context.Context, actor string) ([]Corporation, error) {
		return []Corporation{{ID: 10, Name: "QA", Manage: actor == adminID, Compensate: actor == adminID}}, nil
	}
	center := approval.NewService(nil, s.Pool)
	center.Sources = []reviewqueue.Source{{
		ID: "welfare", Access: s.ApprovalAccess, QueryAuthorized: s.ApprovalQueueAuthorized,
		Snapshot: s.ApprovalSnapshot, Decorate: s.ApprovalDecorate,
	}}
	projection := approval.NewProjection(s.Pool)
	check := func(v Case, state, view string) {
		t.Helper()
		if v.State != state {
			t.Fatalf("case %d: want %s, got %s", v.ID, state, v.State)
		}
		if err := projection.Reconcile(ctx, center.Sources); err != nil {
			t.Fatal(err)
		}
		for _, indexed := range []bool{false, true} {
			center.UseIndex = indexed
			for _, tab := range []string{"pending", "fulfillment", "history"} {
				out, err := center.List(ctx, adminID, reviewqueue.Filter{View: tab}, "")
				if err != nil || len(out.Unavailable) > 0 {
					t.Fatalf("read %s indexed=%t: %v %v", tab, indexed, err, out.Unavailable)
				}
				// History remains visible after the first decision, including a reversal.
				if tab != view && !(tab == "history" && v.Version > 1) {
					if len(out.Items) != 0 {
						t.Fatalf("stale %s entry in %s indexed=%t", state, tab, indexed)
					}
					continue
				}
				if len(out.Items) != 1 {
					t.Fatalf("want one %s in %s indexed=%t, got %d", state, tab, indexed, len(out.Items))
				}
				row := out.Items[0]
				if row.ID != v.ID || row.State != state || row.Account != userID || row.Version != v.Version || row.Amount != v.Award {
					t.Fatalf("%s indexed=%t returned %d/%s v%d award %d, expected %d/%s v%d award %d", tab, indexed, row.ID, row.State, row.Version, row.Amount, v.ID, state, v.Version, v.Award)
				}
			}
		}
	}
	execute := func(actor string, c Command) Case {
		t.Helper()
		data, err := s.Execute(ctx, actor, c)
		if err != nil {
			t.Fatalf("%s: %v", c.Action, err)
		}
		var v Case
		if err = json.Unmarshal(data, &v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	setQuota(t, s, Config{Enabled: true, EffectiveAt: "2020-01-01T00:00:00Z"})
	lost := time.Now().UTC().Add(-time.Hour).Truncate(time.Second)
	s.Losses = func(context.Context, string, int64, int64, int64, int64) ([]Loss, error) {
		return []Loss{{ID: 987, CharacterID: 123, CorporationID: 10, ShipTypeID: 34, At: lost}}, nil
	}
	var contracts []eve.DeliveryContract
	s.PaymentContracts = func(context.Context, pgx.Tx, string, int64, string, time.Time) ([]eve.DeliveryContract, error) {
		return contracts, nil
	}
	s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
		return map[int64]string{123: userID, 456: adminID}, nil
	}
	s.ClaimDelivery = eve.ClaimDeliveryTx
	v := execute(userID, Command{Action: "apply", CorporationID: 10, Kind: "srp", RequestKey: key(9001),
		Detail: Detail{SyncedLoss: true, CharacterID: 123, ShipTypeID: 34, KillmailID: 987, OccurredAt: lost.Format(time.RFC3339), Description: "军团集结损失", Evidence: "KM 与合同证据"}})
	check(v, "submitted", "pending")
	const amount = 50_000_000_000
	v = execute(adminID, quotaApprove(v, amount, 9002))
	check(v, "approved", "fulfillment")
	revert := func(v Case, n int) Command {
		return Command{Action: "revert_approval", ID: v.ID, Version: v.Version, RequestKey: key(n), Note: "复查", ConfirmedNotDelivered: true}
	}
	v = execute(adminID, revert(v, 9003))
	check(v, "submitted", "pending")
	v = execute(adminID, Command{Action: "reject", ID: v.ID, Version: v.Version, RequestKey: key(9004), Note: "证据有误"})
	check(v, "rejected", "history")
	v = execute(adminID, revert(v, 9005))
	check(v, "submitted", "pending")
	v = execute(adminID, quotaApprove(v, amount, 9006))
	check(v, "approved", "fulfillment")
	contracts = []eve.DeliveryContract{{
		ID: 567, OwnerKind: "character", OwnerID: 123, Title: lossReference(v),
		Type: "item_exchange", Status: "outstanding", IssuerID: 456, IssuerCorporationID: 10,
		AssigneeID: 123, Issued: time.Now().UTC(), ItemsReady: true, Price: "0",
		Reward: "500000000", ContentToken: "fixed",
	}}
	if _, err := s.Execute(ctx, adminID, revert(v, 9007)); !errors.Is(err, ErrCancellationPayment) {
		t.Fatalf("outstanding contract: %v", err)
	}
	deliver := func() Case {
		t.Helper()
		if err := s.CheckDelivery(ctx, v.ID); err != nil {
			t.Fatal(err)
		}
		next, err := store.Read(ctx, s.Pool, v.ID)
		if err != nil {
			t.Fatal(err)
		}
		return next
	}
	v = deliver()
	check(v, "executing", "history")
	contracts[0].Status = "finished"
	contracts[0].AcceptorID = 123
	contracts[0].Completed = time.Now().UTC().Format(time.RFC3339Nano)
	v = deliver()
	check(v, "completed", "history")
	if _, err := s.Execute(ctx, adminID, revert(v, 9008)); err == nil {
		t.Fatal("completed payment was reverted")
	}
}

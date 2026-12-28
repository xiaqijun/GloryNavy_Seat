package welfare

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

// Use a separate read in the callback to prove the new version was committed.
func captureCaseRefresh(t *testing.T, s *Service) func() []reviewqueue.Item {
	t.Helper()
	var seen []reviewqueue.Item
	s.AfterCaseChange = func(ctx context.Context, id int64) {
		t.Helper()
		item, err := s.ApprovalCaseSnapshot(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		all, err := s.ApprovalSnapshot(ctx)
		if err != nil || len(all) != 1 || !reflect.DeepEqual(all[0], item) || len(item.Actions) != 0 {
			t.Fatalf("single and full welfare snapshots differ for case %d: %v", id, err)
		}
		seen = append(seen, item)
	}
	return func() []reviewqueue.Item { return seen }
}

func TestWelfareCaseRefreshCommands(t *testing.T) {
	s, _ := fixture(t)
	ctx := t.Context()
	seen := captureCaseRefresh(t, s)
	v := mustReversionCase(t, s, userID, limitedActivityApplication(t, s, false))
	reject := Command{Action: "reject", ID: v.ID, Version: v.Version, RequestKey: key(41101), Note: "reject"}
	if _, err := s.Execute(ctx, userID, reject); err == nil {
		t.Fatal("self review succeeded")
	}
	rejected := mustReversionCase(t, s, adminID, reject)
	mustReversionCase(t, s, adminID, reject) // Replay.
	reopened := mustReversionCase(t, s, adminID, Command{Action: "revert_approval", ID: v.ID, Version: rejected.Version, RequestKey: key(41102), Note: "reopen"})
	cancelled := mustReversionCase(t, s, userID, Command{Action: "cancel", ID: v.ID, Version: reopened.Version, RequestKey: key(41103), Note: "cancel"})
	want := []Case{v, rejected, reopened, cancelled}
	if len(seen()) != len(want) {
		t.Fatalf("refresh count %d, want %d", len(seen()), len(want))
	}
	for i, c := range want {
		got := seen()[i]
		if got.ID != c.ID || got.Version != c.Version || got.State != c.State || got.Source != "welfare" {
			t.Fatalf("refresh %d: case %d version %d state %s", i, got.ID, got.Version, got.State)
		}
	}
	grant := Command{Action: "grant", RequestKey: key(41104), CorporationID: 10, Note: "贡献奖励", Lines: []GrantLine{{userID, 1234}}}
	q, err := s.Preview(ctx, adminID, grant)
	if err != nil {
		t.Fatal(err)
	}
	grant.Token = q.Token
	raw, err := s.Execute(ctx, adminID, grant)
	var grants []Case
	if err != nil || json.Unmarshal(raw, &grants) != nil || len(grants) != 1 {
		t.Fatalf("grant failed: %v", err)
	}
	g := grants[0]
	mustReversionCase(t, s, adminID, Command{Action: "reverse", ID: g.ID, Version: g.Version, RequestKey: key(41105), Note: "误发核实"})
	if _, err := s.ApprovalCaseSnapshot(ctx, g.ID); !errors.Is(err, pgx.ErrNoRows) || len(seen()) != len(want) {
		t.Fatalf("grant entered approval queue: %v", err)
	}
}

func TestWelfareCaseRefreshLinkedDelivery(t *testing.T) {
	s, v, c := deliveryFixture(t)
	ctx := t.Context()
	seen := captureCaseRefresh(t, s)
	linked := mustReversionCase(t, s, adminID, linkCommand(v, c, 41106))
	if err := s.CheckDelivery(ctx, v.ID); err != nil {
		t.Fatal(err)
	}
	if len(seen()) != 1 || seen()[0].Version != linked.Version || seen()[0].State != "executing" {
		t.Fatal("manual link should publish once, unchanged check should not publish")
	}
	c.Status, c.AcceptorID, c.Completed = "finished", 123, "2026-09-03T00:00:00Z"
	if err := s.CheckDelivery(ctx, v.ID); err != nil {
		t.Fatal(err)
	}
	if len(seen()) != 2 || seen()[1].Version != linked.Version+1 || seen()[1].State != "completed" {
		t.Fatal("linked contract verification did not publish completion")
	}
}

func TestWelfareCaseRefreshAutoPayment(t *testing.T) {
	s, v, old := repairedCase(t)
	ctx := t.Context()
	seen := captureCaseRefresh(t, s)
	c := eve.DeliveryContract{ID: 567, OwnerKind: "character", OwnerID: 123, Title: old, Type: "item_exchange", Status: "outstanding",
		IssuerID: 456, IssuerCorporationID: 10, AssigneeID: 123, Issued: time.Now().Add(-time.Hour), ItemsReady: true, Price: "0", Reward: "123", ContentToken: "unchanged"}
	s.PaymentContracts = func(_ context.Context, _ pgx.Tx, _ string, _ int64, ref string, _ time.Time) ([]eve.DeliveryContract, error) {
		if ref == old {
			return []eve.DeliveryContract{c}, nil
		}
		return nil, nil
	}
	for range 2 {
		if err := s.CheckDelivery(ctx, v.ID); err != nil {
			t.Fatal(err)
		}
	}
	if len(seen()) != 1 || seen()[0].Version != v.Version+1 || seen()[0].Status != "awaiting_acceptance" {
		t.Fatal("automatic link should publish once across repeated checks")
	}
	c.Status, c.AcceptorID, c.Completed = "finished", 123, time.Now().Add(-time.Minute).Format(time.RFC3339)
	for range 2 {
		if err := s.CheckDelivery(ctx, v.ID); err != nil {
			t.Fatal(err)
		}
	}
	if len(seen()) != 2 || seen()[1].Version != v.Version+2 || seen()[1].State != "completed" {
		t.Fatal("automatic verification should publish completion once")
	}
}

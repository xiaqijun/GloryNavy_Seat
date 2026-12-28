package welfare

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func TestLossPaymentUncertainStatusBlocksHandoff(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	s.ClaimDelivery = eve.ClaimDeliveryTx
	var candidates []eve.DeliveryContract
	s.PaymentContracts = func(context.Context, pgx.Tx, string, int64, string, time.Time) ([]eve.DeliveryContract, error) {
		return candidates, nil
	}
	s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
		return map[int64]string{123: userID, 456: adminID}, nil
	}
	for _, status := range []string{"failed", "reversed"} {
		t.Run(status, func(t *testing.T) {
			v, err := store.Save(ctx, s.Pool, Case{
				AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved",
				Detail: raw(Detail{CharacterID: 123, Reviewer: adminID}), Award: 12345, Keys: []string{},
			})
			if err != nil {
				t.Fatal(err)
			}
			original := eve.DeliveryContract{
				ID: 1000 + 2*v.ID, OwnerKind: "character", OwnerID: 123, Title: v.Reference,
				Type: "item_exchange", Status: status, IssuerID: 456, IssuerCorporationID: 10,
				AssigneeID: 123, Issued: v.CreatedAt, ItemsReady: true, Price: "0", Reward: "123", ContentToken: "fixed",
			}
			other := original
			other.ID++
			other.Status, other.AcceptorID = "finished", 123
			other.Completed = other.Issued.Add(time.Second).Format(time.RFC3339Nano)
			check := func(state, payment string, pinned int64) Case {
				t.Helper()
				if err := s.CheckDelivery(ctx, v.ID); err != nil {
					t.Fatal(err)
				}
				got, err := store.Read(ctx, s.Pool, v.ID)
				if err != nil {
					t.Fatal(err)
				}
				var d Detail
				if err := json.Unmarshal(got.Detail, &d); err != nil {
					t.Fatal(err)
				}
				var id int64
				if d.Delivery != nil {
					id = d.Delivery.Contract.ID
				}
				if got.State != state || d.PaymentStatus != payment || id != pinned {
					t.Errorf("got %s/%s linked=%d, want %s/%s linked=%d", got.State, d.PaymentStatus, id, state, payment, pinned)
				}
				return got
			}
			candidates = []eve.DeliveryContract{original}
			first := check("approved", "mismatch", 0)
			if check("approved", "mismatch", 0).Version != first.Version {
				t.Fatal("unchanged uncertain evidence wrote a second version")
			}
			candidates = []eve.DeliveryContract{original, other}
			check("approved", "multiple_contracts", 0)
			var claims int
			if err := s.Pool.QueryRow(ctx, "SELECT count(*) FROM eve_delivery_claims WHERE contract_id IN ($1,$2)", original.ID, other.ID).Scan(&claims); err != nil || claims != 0 {
				t.Fatalf("uncertain evidence reserved a contract: %d, %v", claims, err)
			}
			original.Status = "cancelled"
			other.Status, other.AcceptorID, other.Completed = "outstanding", 0, ""
			candidates = []eve.DeliveryContract{original, other}
			check("executing", "awaiting_acceptance", other.ID)
			other.Status = status
			candidates = []eve.DeliveryContract{other}
			check("executing", "mismatch", other.ID)
			other.Status, other.AcceptorID = "finished", 123
			other.Completed = other.Issued.Add(time.Second).Format(time.RFC3339Nano)
			candidates = []eve.DeliveryContract{other}
			final := check("completed", "finished", other.ID)
			if check("completed", "finished", other.ID).Version != final.Version {
				t.Fatal("duplicate completion")
			}
		})
	}
}

func TestLossPaymentRetiredContractObservation(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	s.ClaimDelivery = eve.ClaimDeliveryTx
	v, err := store.Save(ctx, s.Pool, Case{
		AccountID: userID, CorporationID: 10, Kind: "srp", State: "approved",
		Detail: raw(Detail{CharacterID: 123, Reviewer: adminID}), Award: 12345, Keys: []string{},
	})
	if err != nil {
		t.Fatal(err)
	}
	c := eve.DeliveryContract{
		ID: 7123, OwnerKind: "character", OwnerID: 123, Title: v.Reference,
		Type: "item_exchange", Status: "outstanding", IssuerID: 456, IssuerCorporationID: 10,
		AssigneeID: 123, Issued: v.CreatedAt, ItemsReady: true, Price: "0", Reward: "123", ContentToken: "fixed",
	}
	rows := []eve.DeliveryContract{c}
	s.PaymentContracts = func(context.Context, pgx.Tx, string, int64, string, time.Time) ([]eve.DeliveryContract, error) {
		return rows, nil
	}
	s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
		return map[int64]string{123: userID, 456: adminID}, nil
	}
	var recorded json.RawMessage
	check := func(status, reason string) Case {
		t.Helper()
		if err := s.CheckDelivery(ctx, v.ID); err != nil {
			t.Fatal(err)
		}
		got, err := store.Read(ctx, s.Pool, v.ID)
		if err != nil {
			t.Fatal(err)
		}
		var d Detail
		if err := json.Unmarshal(got.Detail, &d); err != nil {
			t.Fatal(err)
		}
		if got.State != "executing" || d.PaymentStatus != status || d.ContractStatus != reason {
			t.Fatalf("got %s/%s/%s, want executing/%s/%s", got.State, d.PaymentStatus, d.ContractStatus, status, reason)
		}
		if d.Delivery == nil || d.Delivery.Contract.ID != c.ID || d.Delivery.VerifiedAt != nil {
			t.Fatal("lost or completed original evidence")
		}
		if recorded == nil {
			recorded = raw(d.Delivery)
		}
		if !equalDetail(recorded, raw(d.Delivery)) {
			t.Fatal("rewrote the original delivery")
		}
		return got
	}
	check("awaiting_acceptance", "")
	for _, status := range []string{"deleted", "cancelled", "rejected"} {
		rows = []eve.DeliveryContract{c}
		rows[0].Status = status
		got := check("contract_unavailable", "contract_"+status)
		rows[0].CheckedAt = time.Now().UTC()
		if check("contract_unavailable", "contract_"+status).Version != got.Version {
			t.Fatal("repeat observation wrote a new version")
		}
		item, err := s.ApprovalDetail(ctx, adminID, v.ID)
		if err != nil {
			t.Fatal(err)
		}
		if item.Status != "contract_unavailable" || len(item.Actions) != 1 || item.Actions[0] != "revert_approval" {
			t.Fatalf("incorrect action after retirement: %s %v", item.Status, item.Actions)
		}
		var payload struct {
			Detail Detail `json:"detail"`
		}
		if err := json.Unmarshal(item.Payload, &payload); err != nil || payload.Detail.ContractStatus != "contract_"+status {
			t.Fatalf("missing approval detail: %v", err)
		}
		rows = nil
		check("contract_unavailable", "")
	}
	rows = []eve.DeliveryContract{c, c}
	rows[0].Status = "deleted"
	rows[1].ID++
	check("mismatch", "")
	rows = []eve.DeliveryContract{c}
	check("awaiting_acceptance", "")
	var claims int
	if err := s.Pool.QueryRow(ctx, "SELECT count(*) FROM eve_delivery_claims WHERE module='welfare' AND reference_id=$1 AND contract_id=$2", v.ID, c.ID).Scan(&claims); err != nil || claims != 1 {
		t.Fatalf("delivery claim lost: %d, %v", claims, err)
	}
}

func TestRetiredStatusRejectsConflictingEvidence(t *testing.T) {
	now := time.Now().UTC()
	v := Case{CorporationID: 10, Reference: "SRP-20261228-000001", CreatedAt: now.Add(-time.Hour)}
	refs := []string{v.Reference}
	original := eve.DeliveryContract{
		ID: 7123, OwnerKind: "character", OwnerID: 123, AssigneeID: 123, Type: "item_exchange", Title: v.Reference,
		IssuerID: 456, IssuerCorporationID: 10, Issued: now.Add(-time.Minute), CheckedAt: now, Status: "outstanding",
	}
	d := Detail{CharacterID: 123, Delivery: &Delivery{Automatic: true, Contract: original}}
	retired := original
	retired.Status = "deleted"
	if got := observedRetirement(v, d, refs, []eve.DeliveryContract{retired}); got != "contract_deleted" {
		t.Fatal(got)
	}
	for _, change := range []func(*eve.DeliveryContract){
		func(c *eve.DeliveryContract) { c.ID++ },
		func(c *eve.DeliveryContract) { c.OwnerKind = "corporation" },
		func(c *eve.DeliveryContract) { c.OwnerID++ },
		func(c *eve.DeliveryContract) { c.AssigneeID++ },
		func(c *eve.DeliveryContract) { c.IssuerID++ },
		func(c *eve.DeliveryContract) { c.IssuerCorporationID++ },
		func(c *eve.DeliveryContract) { c.Type = "courier" },
		func(c *eve.DeliveryContract) { c.Title += "9" },
		func(c *eve.DeliveryContract) { c.Issued = c.Issued.Add(time.Second) },
		func(c *eve.DeliveryContract) { c.CheckedAt = now.Add(-time.Second) },
		func(c *eve.DeliveryContract) { c.Status = "failed" },
		func(c *eve.DeliveryContract) { c.Status = "reversed" },
	} {
		c := retired
		change(&c)
		if got := observedRetirement(v, d, refs, []eve.DeliveryContract{c}); got != "" {
			t.Fatalf("accepted a different or uncertain contract: %+v", c)
		}
	}
	if got := observedRetirement(v, d, refs, []eve.DeliveryContract{retired, retired}); got != "" {
		t.Fatal("duplicate evidence accepted")
	}
}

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

func TestLossIssuerCompensationScope(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	s.ClaimDelivery = eve.ClaimDeliveryTx
	for _, kind := range []string{"srp", "solo", "supercarrier", "titan"} {
		t.Run(kind, func(t *testing.T) {
			v, err := store.Save(ctx, s.Pool, Case{
				AccountID: userID, CorporationID: 10, Kind: kind, State: "approved",
				Detail: raw(Detail{CharacterID: 123, Reviewer: adminID}), Award: 12345, Keys: []string{},
			})
			if err != nil {
				t.Fatal(err)
			}
			contract := eve.DeliveryContract{
				ID: 6000 + v.ID, OwnerKind: "character", OwnerID: 123, Title: v.Reference,
				Type: "item_exchange", Status: "outstanding", IssuerID: 456, IssuerCorporationID: 10,
				AssigneeID: 123, Issued: v.CreatedAt, ItemsReady: true, Price: "0", Reward: "123", ContentToken: "fixed",
			}
			s.PaymentContracts = func(_ context.Context, _ pgx.Tx, account string, recipient int64, ref string, _ time.Time) ([]eve.DeliveryContract, error) {
				if account != userID || recipient != 123 || ref != v.Reference {
					t.Fatal("unexpected payment lookup")
				}
				return []eve.DeliveryContract{contract}, nil
			}
			issuer, scope := otherID, int64(20)
			s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
				return map[int64]string{123: userID, 456: issuer}, nil
			}
			s.CompensationScope = func(_ context.Context, id string, corp int64) (bool, error) {
				return id == issuer && corp == scope, nil
			}
			check := func(state, status string, linked bool) Detail {
				t.Helper()
				if err := s.CheckDelivery(ctx, v.ID); err != nil {
					t.Fatal(err)
				}
				row, err := store.Read(ctx, s.Pool, v.ID)
				if err != nil {
					t.Fatal(err)
				}
				var d Detail
				if err := json.Unmarshal(row.Detail, &d); err != nil {
					t.Fatal(err)
				}
				if row.State != state || d.PaymentStatus != status || (d.Delivery != nil) != linked {
					t.Fatalf("got %s/%s linked=%t, want %s/%s linked=%t", row.State, d.PaymentStatus, d.Delivery != nil, state, status, linked)
				}
				return d
			}
			check("approved", "issuer_unverified", false)
			issuer, scope = userID, 10
			check("approved", "issuer_unverified", false)
			issuer = otherID
			if kind == "supercarrier" || kind == "titan" {
				check("approved", "issuer_unverified", false)
				return
			}
			check("executing", "awaiting_acceptance", true)
			contract.Status, contract.AcceptorID = "finished", 123
			contract.Completed = contract.Issued.Add(time.Second).Format(time.RFC3339Nano)
			scope = 0
			held := check("executing", "issuer_unverified", true)
			if held.Delivery.Contract.ID != contract.ID || held.Delivery.VerifiedAt != nil {
				t.Fatal("revoked issuer lost or completed the original delivery")
			}
			scope = 10
			done := check("completed", "finished", true)
			if done.Executor != otherID || done.Delivery.VerifiedAt == nil {
				t.Fatal("restored officer's delivery was not verified")
			}
		})
	}
}

package welfare

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func TestReversionRespectsPendingHullAndCapitalApplications(t *testing.T) {
	for _, decision := range []string{"rejected", "cancelled"} {
		t.Run("growth/"+decision, func(t *testing.T) {
			s, _ := fixture(t)
			s.Characters = func(_ context.Context, actor string) ([]Character, error) {
				return []Character{{ID: 123, AccountID: actor, CorporationID: 10}, {ID: 456, AccountID: actor, CorporationID: 10}}, nil
			}
			s.GrowthFitting = func(_ context.Context, _ string, corp, id int64) (GrowthFitting, error) {
				return GrowthFitting{ID: id, Name: "Training", ShipTypeID: 587, Version: 1, Fit: json.RawMessage(`{"ship_type_id":"587","items":[]}`)}, nil
			}
			for i, kind := range []string{"growth_fitting_1", "growth_fitting_2"} {
				cfg := Config{Enabled: true, EffectiveAt: time.Now().Add(-time.Hour).Format(time.RFC3339), FittingID: int64(i + 1), Rewards: &GrowthRewards{ISKMinor: 10000}}
				if _, err := s.Execute(context.Background(), adminID, Command{Action: "configure", CorporationID: 10, Kind: kind, RequestKey: key(33500 + i), Config: cfg}); err != nil {
					t.Fatal(err)
				}
			}
			// Different characters and fittings still share one hull allowance.
			first := Command{Action: "apply", CorporationID: 10, Kind: "growth_fitting_1", RequestKey: key(33502), Detail: Detail{CharacterID: 123}}
			second := Command{Action: "apply", CorporationID: 10, Kind: "growth_fitting_2", RequestKey: key(33503), Detail: Detail{CharacterID: 456}}
			checkReversionOccupancy(t, s, decision, first, second, ErrGrowthClaimed)
		})
		t.Run("supercarrier/"+decision, func(t *testing.T) {
			s, purchase := capitalFixture(t)
			if _, err := s.Execute(context.Background(), adminID, Command{Action: "configure", CorporationID: 10, Kind: "supercarrier", RequestKey: key(33500), Config: Config{Enabled: true}}); err != nil {
				t.Fatal(err)
			}
			first := Command{Action: "apply", CorporationID: 10, Kind: "supercarrier", RequestKey: key(33502), Detail: Detail{CharacterID: 123, ContractID: purchase.ID}}
			second := first
			second.RequestKey = key(33503)
			checkReversionOccupancy(t, s, decision, first, second, ErrConflict)
		})
	}
}

func checkReversionOccupancy(t *testing.T, s *Service, decision string, first, second Command, wantErr error) {
	t.Helper()
	ctx := context.Background()
	a := mustReversionCase(t, s, userID, first)
	var reopen Command
	wantState := "submitted"
	if decision == "cancelled" {
		approved := mustReversionCase(t, s, adminID, Command{Action: "approve", ID: a.ID, Version: a.Version, RequestKey: key(33504), Note: "approve"})
		reopen = cancelForReversion(t, s, approved, 33505)
		wantState = "cancel_requested"
	} else {
		rejected := mustReversionCase(t, s, adminID, Command{Action: "reject", ID: a.ID, Version: a.Version, RequestKey: key(33504), Note: "reject"})
		reopen = Command{Action: "revert_approval", ID: a.ID, Version: rejected.Version, RequestKey: key(33507), Note: "reopen"}
	}
	b := mustReversionCase(t, s, userID, second)
	if b.ID == a.ID || b.State != "submitted" {
		t.Fatalf("expected a new pending application, got %d %s", b.ID, b.State)
	}
	for range 2 {
		if _, err := s.Execute(ctx, adminID, reopen); !errors.Is(err, wantErr) {
			t.Fatalf("restore with pending application: got %v, want %v", err, wantErr)
		}
		current, err := store.Read(ctx, s.Pool, a.ID)
		if err != nil || current.State != decision || current.Version != reopen.Version || len(current.Keys) != 0 {
			t.Fatalf("failed restore changed original case: %s v%d %v %v", current.State, current.Version, current.Keys, err)
		}
	}
	mustReversionCase(t, s, userID, Command{Action: "cancel", ID: b.ID, Version: b.Version, RequestKey: key(33508)})
	for range 2 {
		restored := mustReversionCase(t, s, adminID, reopen)
		if restored.ID != a.ID || restored.State != wantState || restored.Version != reopen.Version+1 {
			t.Fatalf("unexpected restored case: %d %s v%d", restored.ID, restored.State, restored.Version)
		}
	}
	var audits int
	if err := s.Pool.QueryRow(ctx, "SELECT count(*) FROM welfare_audit WHERE case_id=$1 AND action=$2", a.ID, reopen.Action).Scan(&audits); err != nil || audits != 1 {
		t.Fatalf("expected exactly one successful reversion: %d %v", audits, err)
	}
}

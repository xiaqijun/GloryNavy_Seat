package exchange

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/exchange/internal/store"
)

func TestSettlementDeliveryConflict(t *testing.T) {
	for _, test := range []struct {
		status   string
		evidence string
		conflict bool
	}{
		{"waiting_contract", "[]", false},
		{"waiting_contract", `[{"id":"1","status":"cancelled"},{"id":"2","status":"deleted"},{"id":"3","status":"rejected"}]`, false},
		{"waiting_contract", `[{"status":"cancelled"}]`, true},
		{"waiting_contract", `[{"id":"0","status":"deleted"}]`, true},
		{"waiting_contract", `[{"id":"-1","status":"rejected"}]`, true},
		{"waiting_contract", `[{"id":"1","status":"cancelled"},{"id":"2","status":"failed"}]`, true},
		{"waiting_contract", `[{"id":"1","status":"reversed"}]`, true},
		{"waiting_contract", `[{"id":"1","status":"unknown"}]`, true},
		{"waiting_contract", `[{"id":"1","status":"cancelled"},{"id":"2","status":"outstanding"}]`, true},
		{"waiting_contract", `[{"id":"1","status":"finished"}]`, true},
		{"waiting_contract", `[{}]`, true},
		{"waiting_contract", `{}`, true},
		{"awaiting_acceptance", "[]", true},
		{"evidence_unavailable", "[]", true},
		{"multiple_contracts", "[]", true},
	} {
		d := store.Delivery{Started: true, Status: test.status, Evidence: json.RawMessage(test.evidence)}
		if settlementDeliveryConflict(d) != test.conflict {
			t.Errorf("status=%s evidence=%s want conflict=%t", test.status, test.evidence, test.conflict)
		}
	}
}

func TestSettlementSourcesOwnerAndFrozenAmounts(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	first, err := s.ClaimReward(ctx, manager, quote(shop, 2121))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Pool.Exec(ctx, `UPDATE exchange_redemptions SET reward_content=jsonb_set(reward_content,'{isk_minor}','10531545066'::jsonb) WHERE id=$1`, first); err != nil {
		t.Fatal(err)
	}
	source, err := s.SettlementSources(ctx, manager, []int64{first})
	if err != nil || len(source) != 1 || source[0].ID != first || source[0].ISKMinor != 10531545066 || source[0].CreatedAt.IsZero() || source[0].Conflict {
		t.Fatal(source, err)
	}
	for _, tc := range []struct {
		owner string
		ids   []int64
	}{{member, []int64{first}}, {manager, []int64{first, first + 1}}, {manager, []int64{first, first}}} {
		if got, err := s.SettlementSources(ctx, tc.owner, tc.ids); !errors.Is(err, pgx.ErrNoRows) || len(got) != 0 {
			t.Fatalf("returned partial or unauthorized data: %+v %v", got, err)
		}
	}
}

func TestSettlementGuardsIndividualExchangeEvidence(t *testing.T) {
	ctx := t.Context()
	s, _, shop := rewardFixture(t)
	request := quote(shop, 2122)
	request.RecipientID = 4
	id, err := s.ClaimReward(ctx, member, request)
	if err != nil {
		t.Fatal(err)
	}
	original := installDelivery(t, s, id, 1, "outstanding")
	if err := s.CheckDelivery(ctx, id); err != nil {
		t.Fatal(err)
	}
	deliveryState(t, s, id, "pending", "awaiting_acceptance")
	candidate := *original
	candidate.ID++
	candidate.Title = "BATCH-20261104-000059"
	candidate.Status = "finished"
	check := func(conflict bool) {
		t.Helper()
		sources, err := s.SettlementSources(ctx, member, []int64{id})
		if err != nil || len(sources) != 1 || sources[0].Conflict != conflict {
			t.Fatal(sources, err)
		}
		tx, err := s.Pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		var want error
		if conflict {
			want = ErrConflict
		}
		if err := s.StartSettlementTx(ctx, tx, reviewer, member, id); !errors.Is(err, want) {
			t.Fatalf("preparation got %v want %v", err, want)
		}
		if err := s.CompleteMergedDeliveryTx(ctx, tx, id, candidate, reviewer); !errors.Is(err, want) {
			t.Fatalf("completion got %v want %v", err, want)
		}
		if conflict {
			d, err := store.ReadDelivery(ctx, tx, id)
			var history []eve.DeliveryContract
			if err != nil || json.Unmarshal(d.Evidence, &history) != nil || len(history) != 1 || history[0].ID != original.ID {
				t.Fatal("lost individual contract evidence", err)
			}
		}
	}
	check(true)
	original.Status = "cancelled"
	if err := s.CheckDelivery(ctx, id); err != nil {
		t.Fatal(err)
	}
	deliveryState(t, s, id, "pending", "waiting_contract")
	check(false)
}

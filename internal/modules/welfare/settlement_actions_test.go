package welfare

import (
	"slices"
	"testing"

	"glorynavy.local/seat/internal/modules/welfare/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

func TestSettlementActionsOnlyRestrictMergedCancellations(t *testing.T) {
	ctx := t.Context()
	s, _ := fixture(t)
	_, err := store.CreateSettlementBatch(ctx, s.Pool, adminID, key(6611), "", userID, "BATCH-20261227-000012", 100, raw([]string{}), raw([]string{"123"}), []store.SettlementSelection{
		{Source: "welfare", SourceID: 44}, {Source: "exchange", SourceID: 45},
	})
	if err != nil {
		t.Fatal(err)
	}
	wf := []string{"approve_cancel", "reject_cancel"}
	ex := []string{"cancelled", "pending"}
	items := []reviewqueue.Item{
		{Source: "welfare", ID: 44, State: "cancel_requested", Actions: wf},
		{Source: "exchange", ID: 44, State: "cancel_requested", Actions: ex},
		{Source: "welfare", ID: 45, State: "cancel_requested", Actions: wf},
		{Source: "exchange", ID: 45, State: "cancel_requested", Actions: ex},
		{Source: "exchange", ID: 45, State: "cancel_requested", Actions: []string{}},
		{Source: "loan", ID: 44, State: "submitted", Actions: []string{"approve", "reject"}},
	}
	if err := s.RestrictMergedActions(ctx, items); err != nil {
		t.Fatal(err)
	}
	for n, wanted := range [][]string{{"reject_cancel"}, {"cancelled", "pending"}, {"approve_cancel", "reject_cancel"}, {"pending"}, {}, {"approve", "reject"}} {
		if !slices.Equal(wanted, items[n].Actions) || items[n].Actions == nil {
			t.Fatalf("item %d: %v", n, items[n].Actions)
		}
	}
}

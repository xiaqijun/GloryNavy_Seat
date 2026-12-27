package welfare

import (
	"bytes"
	"slices"
	"testing"

	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

func TestWelfareActionsMatchSourceAndIndex(t *testing.T) {
	linked := &Delivery{Contract: eve.DeliveryContract{ID: 981891, Title: "private-proof"}}
	coins := &GrowthRewards{Coins: 10}
	for _, tc := range []struct {
		kind, state string
		detail      Detail
		want        []string
	}{
		{"alliance", "submitted", Detail{}, []string{"approve", "reject", "information", "external"}},
		{"solo", "submitted", Detail{}, []string{"approve", "reject", "information"}},
		{"alliance", "approved", Detail{}, []string{"revert_approval", "execute", "void"}},
		{"alliance", "executing", Detail{}, []string{"revert_approval", "complete"}},
		{"alliance", "executing", Detail{Delivery: linked}, []string{"revert_approval"}},
		{"solo", "executing", Detail{}, []string{"revert_approval", "handoff"}},
		{"solo", "executing", Detail{PaymentStatus: "contract_unavailable"}, []string{"revert_approval"}},
		{"solo", "approved", Detail{Delivery: linked}, []string{"revert_approval"}},
		{"grant", "approved", Detail{}, nil},
		{"growth_test", "approved", Detail{Rewards: coins}, []string{"revert_approval", "release_coins"}},
		{"growth_test", "executing", Detail{Rewards: coins, Delivery: linked}, []string{"revert_approval"}},
	} {
		v := Case{Kind: tc.kind, State: tc.state, AccountID: userID}
		row := reviewqueue.Item{Source: "welfare", Kind: v.Kind, State: v.State, Account: userID, Payload: approvalSummary(v, tc.detail)}
		if bytes.Contains(row.Payload, []byte("private-proof")) {
			t.Fatal("delivery included in shared summary")
		}
		for _, actor := range []string{adminID, userID} {
			want := tc.want
			if actor == userID {
				want = nil
			}
			src, idx := row, row
			decorateApproval(actor, &src, tc.detail)
			if err := (&Service{}).ApprovalDecorate(t.Context(), actor, &idx); err != nil {
				t.Fatal(err)
			}
			if !slices.Equal(src.Actions, want) || !slices.Equal(idx.Actions, want) {
				t.Errorf("%s/%s source %v index %v want %v", tc.kind, tc.state, src.Actions, idx.Actions, want)
			}
		}
	}
}

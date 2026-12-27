package store

import (
	"testing"

	"glorynavy.local/seat/internal/platform/reviewqueue"
)

func TestWelfareBucketAfterReversion(t *testing.T) {
	for _, tc := range []struct{ state, status, want string }{
		{"submitted", "mismatch", "pending"},
		{"external", "contract_unavailable", "pending"},
		{"information", "mismatch", "information"},
		{"reversed", "waiting_contract", "history"},
		{"approved", "evidence_unavailable", "exceptions"},
		{"executing", "awaiting_acceptance", "history"},
	} {
		item := reviewqueue.Item{Source: "welfare", State: tc.state, Status: tc.status}
		if got := bucket(item); got != tc.want {
			t.Errorf("state=%s status=%s got=%s want=%s", tc.state, tc.status, got, tc.want)
		}
	}
}

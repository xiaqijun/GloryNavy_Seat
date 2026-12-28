package approval

import (
	"strings"
	"testing"

	"glorynavy.local/seat/internal/platform/reviewqueue"
)

func TestCancellationReminderPhase(t *testing.T) {
	for _, tc := range []struct {
		source  string
		actions []string
		phase   string
	}{
		{"exchange", []string{"cancelled", "pending"}, "待审核取消"},
		{"welfare", []string{"approve_cancel", "reject_cancel"}, "待审核取消"},
		{"welfare", []string{"approve", "reject"}, "待审批"},
	} {
		item := approvalReminderMessage(reviewqueue.Item{Source: tc.source, Actions: tc.actions})
		if !strings.HasSuffix(item.Title, " · "+tc.phase) {
			t.Errorf("%s %v: %s", tc.source, tc.actions, item.Title)
		}
	}
}

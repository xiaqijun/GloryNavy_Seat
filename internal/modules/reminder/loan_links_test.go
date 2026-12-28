package reminder

import (
	"context"
	"strings"
	"testing"
	"time"

	"glorynavy.local/seat/internal/platform/remindermessage"
)

func TestLoanReminderOperationsLinks(t *testing.T) {
	const origin = "https://example.com"
	for kind, path := range map[string]string{
		"loan_result":         "/loans/operations",
		"loan_due":            "/loans/operations",
		"loan_overdue":        "/loans/operations",
		"collateral_pending":  "/loans/operations",
		"loan_funding":        "/loans/operations?scope=all",
		"guarantee_pending":   "/loans/operations?ledger=guarantees",
		"contribution_result": "/loans/operations?ledger=lending",
	} {
		t.Run(kind, func(t *testing.T) {
			event, ok := eventByID(kind)
			if !ok {
				t.Fatal("missing event")
			}
			s := Service{Origin: origin, Details: map[string]DetailSource{
				kind: func(context.Context, string, time.Time) ([]remindermessage.Item, error) {
					return []remindermessage.Item{{Key: "first", Title: event.Name}, {Key: "second", Title: event.Name}}, nil
				},
			}}
			due := []string{detailKey(kind, "first"), detailKey(kind, "second")}
			for _, render := range []func(string, string, []remindermessage.Item) (string, error){renderMessage, renderEmailMessage} {
				body, err := s.message(context.Background(), "recipient", event, time.Now(), due, render)
				if err != nil || !strings.Contains(body, `href="`+origin+path+`"`) {
					t.Fatalf("expected shared link to %s, err=%v, body=%s", path, err, body)
				}
			}
		})
	}
}

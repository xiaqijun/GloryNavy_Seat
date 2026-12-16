package config

import (
	"errors"
	"strings"
)

// Capture only the rollout settings. The session endpoint exposes the decision for
// the signed-in account, never the list. Missing configuration opts nobody in.
func memberPreviewAccounts(raw string, all bool) (func(string) bool, error) {
	allowed := make(map[string]bool)
	for _, part := range strings.Split(raw, ",") {
		account := strings.ToLower(strings.TrimSpace(part))
		if account == "" {
			continue
		}
		if !isUUID(account) {
			return nil, errors.New("MEMBER_PREVIEW_ACCOUNTS contains an invalid account id")
		}
		allowed[account] = true
	}
	return func(account string) bool {
		return (all && isUUID(account)) || allowed[strings.ToLower(account)]
	}, nil
}

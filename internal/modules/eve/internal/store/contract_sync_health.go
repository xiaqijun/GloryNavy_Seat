package store

import (
	"context"
	"time"
)

// Read only the metadata needed to interpret an empty personal contract search.
// Revocation advances the credential generation before a new target is seeded.
type ContractSyncSnapshot struct {
	Reauthorize, Paginating bool
	State, Reason           string
	Failures                int32
	LastSuccess, GrantStart *time.Time
}

func ReadContractSyncSnapshot(ctx context.Context, db DBTX, id int64, scope string) (ContractSyncSnapshot, error) {
	var s ContractSyncSnapshot
	err := db.QueryRow(ctx, `SELECT c.state='reauthorize' OR NOT ($2=ANY(c.scopes)),
		p.target_id IS NOT NULL, coalesce(t.state,''), coalesce(t.reason,''), coalesce(t.failures,0),
		t.last_success_at, o.observed_since
	FROM eve_credentials c
	LEFT JOIN eve_sync_targets t ON t.character_id=c.character_id
		AND t.resource='character_contracts' AND t.generation=c.grant_generation
	LEFT JOIN eve_contract_cursors p ON p.target_id=t.id AND p.generation=t.generation AND p.owner_id=c.character_id
	LEFT JOIN eve_token_observations o ON o.character_id=c.character_id AND o.generation=c.grant_generation
	WHERE c.character_id=$1`, id, scope).Scan(&s.Reauthorize, &s.Paginating, &s.State, &s.Reason,
		&s.Failures, &s.LastSuccess, &s.GrantStart)
	return s, err
}

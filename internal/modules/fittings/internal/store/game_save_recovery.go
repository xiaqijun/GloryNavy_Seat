package store

import "context"

// ResolveInterruptedSends keeps the original reservation and request key.
// A late completion cannot turn an unknown outcome back into a retryable one.
func ResolveInterruptedSends(ctx context.Context, db DBTX, accounts ...string) error {
	_, err := db.Exec(ctx, `UPDATE fittings_game_saves
		SET state='unknown',reason='confirmation_required',updated_at=now()
		WHERE state='sending' AND created_at < now()-interval '1 minute'
		  AND account_id=ANY($1::text[]::uuid[])`, accounts)
	return err
}

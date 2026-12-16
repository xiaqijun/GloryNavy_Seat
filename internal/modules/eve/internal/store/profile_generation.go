package store

import "context"

// AlignDuePublicProfiles fences queued work that predates revocation. A profile
// uses public ESI data. Private resources remain blocked until reauthorization.
// Keep this scan bounded and skip targets held by another dispatcher.
func (q *Queries) AlignDuePublicProfiles(ctx context.Context) error {
	_, err := q.db.Exec(ctx, `
WITH stale AS (
    SELECT t.id, c.grant_generation
    FROM eve_sync_targets t
    JOIN eve_credentials c USING (character_id)
    WHERE t.resource = 'profile' AND t.state <> 'blocked' AND t.next_due_at <= now()
      AND c.state = 'reauthorize' AND t.generation < c.grant_generation
    ORDER BY t.next_due_at, t.id
    LIMIT 100 FOR UPDATE OF t SKIP LOCKED
)
UPDATE eve_sync_targets t
SET generation = stale.grant_generation, fence = t.fence + 1,
    active_job_id = NULL, lease_until = NULL,
    state = 'idle', reason = '', updated_at = now()
FROM stale WHERE t.id = stale.id`)
	return err
}

package eve

import (
	"net/http"
	"testing"
	"time"

	"glorynavy.local/seat/internal/modules/eve/internal/store"
)

func TestSyncRequeuesDuePublicProfileAfterRevocation(t *testing.T) {
	s, ch := syncFixture(t)
	ctx := t.Context()
	if err := s.auth.Save(ctx, ch); err != nil {
		t.Fatal(err)
	}
	q := store.New(s.pool)
	profile := func() store.EveSyncTarget {
		t.Helper()
		rows, err := q.ListCharacterSync(ctx, ch.ID)
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range rows {
			if row.Resource == "profile" {
				return row
			}
		}
		t.Fatal("missing profile")
		return store.EveSyncTarget{}
	}
	old := profile()
	if !old.ActiveJobID.Valid {
		t.Fatal("expected initial job")
	}
	if err := s.auth.Revoke(ctx, ch.ID); err != nil {
		t.Fatal(err)
	}
	// The public cache deadline must survive revocation, even for a queued job.
	if _, err := s.pool.Exec(ctx, "UPDATE eve_sync_targets SET next_due_at=now()+interval '1 hour' WHERE id=$1", old.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.dispatch(ctx); err != nil {
		t.Fatal(err)
	}
	if v := profile(); v.ActiveJobID != old.ActiveJobID || v.Generation != old.Generation {
		t.Fatal("changed a future target")
	}
	if _, err := s.pool.Exec(ctx, "UPDATE eve_sync_targets SET next_due_at=now()-interval '1 minute' WHERE id=$1", old.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.dispatch(ctx); err != nil {
		t.Fatal(err)
	}
	current := profile()
	if current.Generation != old.Generation+1 || !current.ActiveJobID.Valid || current.ActiveJobID == old.ActiveJobID || current.Fence <= old.Fence {
		t.Fatal("stale profile was not fenced and rescheduled")
	}
	if err := s.dispatch(ctx); err != nil {
		t.Fatal(err)
	}
	if v := profile(); v.ActiveJobID != current.ActiveJobID || v.Fence != current.Fence {
		t.Fatal("repeated scan replaced the current job")
	}
	calls := 0
	s.auth.esi.http.Transport = transportFunc(func(req *http.Request) (*http.Response, error) {
		calls++
		if req.URL.Path != "/characters/123/" || req.Header.Get("Authorization") != "" {
			t.Fatal("expected only the public profile request")
		}
		return esiResponse(characterProfile{Name: "Updated", Corporation: 10}), nil
	})
	for _, job := range []store.EveSyncTarget{old, current, current} {
		if err := s.work(ctx, syncArgs{job.ID, job.Generation}, job.ActiveJobID.Int64, "profile"); err != nil {
			t.Fatal(err)
		}
	}
	if v := profile(); calls != 1 || v.State != "idle" || !v.LastSuccessAt.Valid || !v.NextDueAt.Time.After(time.Now()) || v.DisplayName != "Updated" {
		t.Fatal("public result did not complete exactly once", calls, v.State)
	}
	if auth := authorizationTarget(t, s); auth.State != "blocked" || auth.Reason != "reauthorize" || auth.ActiveJobID.Valid {
		t.Fatal("private target was reactivated")
	}
	if a, err := s.auth.Get(ctx, ch.ID); err != nil || a.State != "reauthorize" {
		t.Fatal("authorization changed", err)
	}
	var count int
	if err := s.pool.QueryRow(ctx, "SELECT count(*) FROM eve_sync_runs WHERE target_id=$1 AND (finished_at IS NULL OR outcome<>'success')", old.ID).Scan(&count); err != nil || count != 0 {
		t.Fatal("unexpected incomplete runs", count, err)
	}
}

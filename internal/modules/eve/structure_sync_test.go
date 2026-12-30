package eve

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/riverqueue/river"
	"glorynavy.local/seat/internal/modules/eve/internal/store"
)

func structureSyncFixture(t *testing.T) (*SyncService, Character, store.EveSyncTarget) {
	t.Helper()
	s, ch := syncFixture(t)
	ch.authorization.Scopes = append(ch.authorization.Scopes, CorporationStarbasesScope)
	if err := s.auth.Save(context.Background(), ch); err != nil {
		t.Fatal(err)
	}
	setContractCorporation(t, s, ch, 10)
	if _, err := s.pool.Exec(context.Background(), "UPDATE eve_role_snapshots SET roles='{Director}' WHERE character_id=$1", ch.ID); err != nil {
		t.Fatal(err)
	}
	return s, ch, contractTarget(t, s, ch.ID, "corporation_structures")
}

func TestStructureSyncManualRefresh(t *testing.T) {
	s, _, target := structureSyncFixture(t)
	s.available.Store(true)
	h := SyncHTTP{Service: s, User: func(*http.Request) string { return "01994763-4111-7000-8000-111111111111" }, Owns: func(_ context.Context, _ string, id int64) (bool, error) { return id == 123, nil }}
	router := chi.NewRouter()
	for _, route := range h.Routes() {
		router.Method(route.Method, route.Path, route.Handler)
	}
	for _, path := range []string{"/sync/characters/123/refresh", fmt.Sprintf("/sync/targets/%d/retry", target.ID), "/sync/characters/456/refresh"} {
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, httptest.NewRequest("POST", path, strings.NewReader(`{"resource":"corporation_structures"}`)))
		if path == "/sync/characters/456/refresh" {
			if recorder.Code != 404 {
				t.Fatal("foreign refresh allowed", recorder.Code)
			}
		} else if recorder.Code != 202 || !strings.Contains(recorder.Body.String(), "already_pending") {
			t.Fatal("structure refresh did not reuse the active job", recorder.Code, recorder.Body.String())
		}
	}
}

func TestStructureSyncKeepsCompleteFuelDuringRateLimitsAndFailures(t *testing.T) {
	s, ch, target := structureSyncFixture(t)
	ctx := context.Background()
	detailStatus := http.StatusOK
	removed := false
	s.auth.esi.http.Transport = transportFunc(func(r *http.Request) (*http.Response, error) {
		switch r.URL.Path {
		case "/corporations/10/starbases/":
			if removed {
				return esiResponse(json.RawMessage(`[{"starbase_id":11,"system_id":21,"state":"online"}]`)), nil
			}
			return esiResponse(json.RawMessage(`[{"starbase_id":11,"system_id":21,"state":"online"},{"starbase_id":12,"system_id":22,"state":"offline"}]`)), nil
		case "/corporations/10/starbases/11/":
			if r.URL.Query().Get("system_id") != "21" {
				t.Fatal("missing POS system ID")
			}
			return esiResponse(json.RawMessage(`{"fuels":[{"type_id":300,"quantity":40}]}`)), nil
		case "/corporations/10/starbases/12/":
			resp := esiResponse(json.RawMessage(`{"fuels":[{"type_id":301,"quantity":80}]}`))
			resp.StatusCode = detailStatus
			return resp, nil
		default:
			t.Fatal("unexpected structure route", r.URL.Path)
			return nil, nil
		}
	})
	// Exercise real shared reservations, including the 200 ms local delay.
	if err := s.work(ctx, syncArgs{target.ID, target.Generation}, target.ActiveJobID.Int64, target.Resource); err != nil {
		t.Fatal(err)
	}
	snapshots, err := s.auth.ReadStructureSnapshots(ctx)
	if err != nil || len(snapshots) != 1 || len(snapshots[0].Rows) != 2 {
		t.Fatal("missing structure snapshot", err)
	}
	before := snapshots[0]
	for i, row := range before.Rows {
		if len(row.Fuel) != 1 || row.Fuel[0].Quantity != int64(40*(i+1)) {
			t.Fatal("local throttling produced missing fuel")
		}
	}
	completed := contractTarget(t, s, ch.ID, target.Resource)
	if before.ValidUntil.Sub(completed.NextDueAt.Time) < 4*time.Minute {
		t.Fatal("structure snapshot expires before the next refresh can finish")
	}
	// This test drives work directly, so complete its River job before
	// dispatching another job with the same generation and target.
	if _, err = s.pool.Exec(ctx, "UPDATE river_job SET state='completed',finalized_at=now() WHERE id=$1", target.ActiveJobID.Int64); err != nil {
		t.Fatal(err)
	}
	if _, err = s.pool.Exec(ctx, `UPDATE eve_esi_cache SET expires_at=now()-interval '1 second';
		UPDATE eve_sync_targets SET next_due_at=now()-interval '1 second' WHERE resource='corporation_structures'`); err != nil {
		t.Fatal(err)
	}
	if err = s.dispatch(ctx); err != nil {
		t.Fatal(err)
	}
	target = contractTarget(t, s, ch.ID, target.Resource)
	// A tower can disappear while its entry is still in the cached list.
	for _, status := range []int{http.StatusServiceUnavailable, http.StatusNotFound} {
		detailStatus = status
		var snooze *river.JobSnoozeError
		if err = s.work(ctx, syncArgs{target.ID, target.Generation}, target.ActiveJobID.Int64, target.Resource); !errors.As(err, &snooze) {
			t.Fatalf("POS detail HTTP %d did not defer the snapshot: %v", status, err)
		}
		after, err := s.auth.ReadStructureSnapshots(ctx)
		if err != nil || len(after) != 1 || !after[0].ObservedAt.Equal(before.ObservedAt) || !after[0].ValidUntil.Equal(before.ValidUntil) ||
			len(after[0].Rows) != 2 || len(after[0].Rows[1].Fuel) != 1 || after[0].Rows[1].Fuel[0].Quantity != 80 {
			t.Fatalf("POS detail HTTP %d replaced complete fuel evidence: %v", status, err)
		}
		if _, err = s.pool.Exec(ctx, "UPDATE eve_sync_targets SET next_due_at=now()-interval '1 second' WHERE id=$1", target.ID); err != nil {
			t.Fatal(err)
		}
	}
	removed = true
	if _, err = s.pool.Exec(ctx, "UPDATE eve_esi_cache SET expires_at=now()-interval '1 second'"); err != nil {
		t.Fatal(err)
	}
	if err = s.work(ctx, syncArgs{target.ID, target.Generation}, target.ActiveJobID.Int64, target.Resource); err != nil {
		t.Fatal("snapshot did not recover after the list refreshed", err)
	}
	after, err := s.auth.ReadStructureSnapshots(ctx)
	if err != nil || len(after) != 1 || len(after[0].Rows) != 1 || after[0].Rows[0].ID != 11 {
		t.Fatal("refreshed list did not remove the missing tower", err)
	}
	if _, err = s.pool.Exec(ctx, "UPDATE eve_role_snapshots SET corporation_id=20 WHERE character_id=$1", ch.ID); err != nil {
		t.Fatal(err)
	}
	if after, err = s.auth.ReadStructureSnapshots(ctx); err != nil || len(after) != 0 {
		t.Fatal("old corporation snapshot exposed after transfer", err)
	}
}

func TestStructureSyncRechecksCorporationAtPublication(t *testing.T) {
	s, ch, target := structureSyncFixture(t)
	ctx := context.Background()
	s.auth.esi.http.Transport = transportFunc(func(*http.Request) (*http.Response, error) {
		if _, err := s.pool.Exec(ctx, "UPDATE eve_role_snapshots SET corporation_id=20 WHERE character_id=$1", ch.ID); err != nil {
			t.Fatal(err)
		}
		return esiResponse(json.RawMessage(`[]`)), nil
	})
	var snooze *river.JobSnoozeError
	if err := s.work(ctx, syncArgs{target.ID, target.Generation}, target.ActiveJobID.Int64, target.Resource); !errors.As(err, &snooze) {
		t.Fatal("transfer did not defer publication", err)
	}
	var written bool
	if err := s.pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM eve_structure_snapshots)").Scan(&written); err != nil || written {
		t.Fatal("departed role published old corporation snapshot", err)
	}
	if row := contractTarget(t, s, ch.ID, target.Resource); row.State != "deferred" || row.Failures != 0 {
		t.Fatal("authorization wait counted as a failed sync")
	}
}

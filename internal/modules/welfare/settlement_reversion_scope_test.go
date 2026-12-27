package welfare

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"glorynavy.local/seat/internal/modules/approval"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

func TestBatchedApprovalActionsAcrossReadPaths(t *testing.T) {
	ctx := t.Context()
	s, _ := fixture(t)
	s.Corporations = func(context.Context, string) ([]Corporation, error) {
		return []Corporation{{ID: 10, Manage: true}}, nil
	}
	s.Scope = func(_ context.Context, actor string, corp int64, _ bool) (bool, error) {
		return actor == otherID && corp == 10, nil
	}
	s.Members = func(context.Context, string, int64) ([]Character, error) {
		return []Character{{ID: 123, CorporationID: 10, AccountID: userID}}, nil
	}
	row, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved", Keys: []string{}, Detail: raw(Detail{CharacterID: 123, Cancellation: &Cancellation{Reason: "check", Decision: "rejected"}})})
	if err != nil {
		t.Fatal(err)
	}
	center := approval.NewService(nil, s.Pool)
	center.Sources = []reviewqueue.Source{{ID: "welfare", Access: s.ApprovalAccess, QueryAuthorized: s.ApprovalQueueAuthorized, Detail: s.ApprovalDetail, Snapshot: s.ApprovalSnapshot, Decorate: s.ApprovalDecorate}}
	if err = approval.NewProjection(s.Pool).Reconcile(ctx, center.Sources); err != nil {
		t.Fatal(err)
	}
	center.IndexReady = func() bool { return true }
	h := approval.Handler{Service: center, User: func(*http.Request) string { return otherID }, RestrictActions: s.RestrictMergedActions}
	r := chi.NewRouter()
	for _, route := range h.Module().Routes {
		r.Method(route.Method, route.Path, route.Handler)
	}
	check := func(want []string) {
		t.Helper()
		for _, indexed := range []bool{true, false} {
			center.UseIndex = indexed
			for _, path := range []string{"/items?view=fulfillment", "/items/welfare/" + strconv.FormatInt(row.ID, 10)} {
				w := httptest.NewRecorder()
				r.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
				var result struct {
					Data struct {
						Actions []string
						Items   []struct{ Actions []string }
					}
				}
				if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &result) != nil || strings.Contains(w.Body.String(), "BATCH-") || strings.Contains(w.Body.String(), "private-note") {
					t.Fatalf("%s response %d", path, w.Code)
				}
				actual := result.Data.Actions
				if strings.Contains(path, "?") && len(result.Data.Items) != 1 {
					t.Fatalf("expected one result: %s got %d", path, len(result.Data.Items))
				}
				if len(result.Data.Items) == 1 {
					actual = result.Data.Items[0].Actions
				}
				if !slices.Equal(actual, want) {
					t.Fatalf("%s indexed=%v actions=%v want=%v", path, indexed, actual, want)
				}
			}
		}
	}
	check([]string{"revert_approval", "revert_cancel_review", "handoff"})
	b, err := store.CreateSettlementBatch(ctx, s.Pool, adminID, key(6724), "private-note", userID, "BATCH-20261227-000019", 100, raw([]string{}), raw([]string{"123"}), []store.SettlementSelection{{Source: "welfare", SourceID: row.ID}})
	if err != nil {
		t.Fatal(err)
	}
	// No reindex: a newly created batch must narrow actions immediately.
	check([]string{"revert_cancel_review"})
	// The write-side guard protects historical membership even after the
	// lock for individual cancellation has been released.
	if _, err := s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_batches SET settlement_reference=NULL WHERE id=$1", b.ID); err != nil {
		t.Fatal(err)
	}
	check([]string{"revert_cancel_review", "handoff"})
}

package welfare

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/approval"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

// Compare a real case against both list paths and the source detail after
// every transition. In particular, cancellation decisions must remain
// reversible without exposing notes in the shared projection.
func TestWelfareApprovalParity(t *testing.T) {
	s, _ := fixture(t)
	ctx := t.Context()
	setQuota(t, s, Config{})
	s.Corporations = func(_ context.Context, actor string) ([]Corporation, error) {
		return []Corporation{{ID: 10, Name: "QA", Manage: actor == adminID || actor == otherID}}, nil
	}
	s.Scope = func(_ context.Context, actor string, corp int64, manage bool) (bool, error) {
		return corp == 10 && (!manage || actor == adminID || actor == otherID), nil
	}
	s.Members = func(context.Context, string, int64) ([]Character, error) {
		return []Character{{ID: 123, Name: "QA", CorporationID: 10, AccountID: userID}}, nil
	}
	s.PaymentContracts = func(context.Context, pgx.Tx, string, int64, string, time.Time) ([]eve.DeliveryContract, error) {
		return nil, nil
	}
	center := approval.NewService(nil, s.Pool)
	center.Sources = []reviewqueue.Source{{
		ID: "welfare", Access: s.ApprovalAccess, QueryAuthorized: s.ApprovalQueueAuthorized,
		Detail: s.ApprovalDetail, Snapshot: s.ApprovalSnapshot, Decorate: s.ApprovalDecorate,
	}}
	projection := approval.NewProjection(s.Pool)
	c := quotaPending(t, s, 53901)
	next := func(actor string, cmd Command) {
		t.Helper()
		result, err := s.Execute(ctx, actor, cmd)
		if err != nil {
			t.Fatalf("%s: %v", cmd.Action, err)
		}
		if err = json.Unmarshal(result, &c); err != nil {
			t.Fatal(err)
		}
	}
	act := func(actor, action string, n int) {
		t.Helper()
		next(actor, Command{Action: action, ID: c.ID, Version: c.Version, RequestKey: key(n), Note: "private-note",
			ConfirmedNotDelivered: true, Detail: Detail{Evidence: "evidence"}})
	}
	check := func(view, operation string, actions ...string) {
		t.Helper()
		if err := projection.Reconcile(ctx, center.Sources); err != nil {
			t.Fatal(err)
		}
		detail, err := s.ApprovalDetail(ctx, adminID, c.ID)
		if err != nil {
			t.Fatal(err)
		}
		for _, indexed := range []bool{false, true} {
			center.UseIndex = indexed
			page, err := center.List(ctx, adminID, reviewqueue.Filter{View: view, Corporation: "10"}, "")
			if err != nil || len(page.Unavailable) != 0 || len(page.Items) != 1 {
				t.Fatalf("index=%t state=%s view=%s count=%d unavailable=%v err=%v", indexed, c.State, view, len(page.Items), page.Unavailable, err)
			}
			for _, tab := range []string{"pending", "information", "fulfillment", "exceptions", "history"} {
				want := int64(0)
				if tab == view || tab == "history" && operation != "" {
					want = 1
				}
				if page.Counts[tab] != want {
					t.Errorf("index=%t state=%s counts[%s]=%d want %d", indexed, c.State, tab, page.Counts[tab], want)
				}
			}
			row := page.Items[0]
			if indexed && strings.Contains(string(row.Payload), "private-note") {
				t.Errorf("index contains a private note after %s", operation)
			}
			if row.ID != c.ID || row.State != c.State || row.Version != c.Version || row.Action != operation || !slices.Equal(row.Actions, actions) {
				t.Errorf("index=%t state=%s got %s v%d %s %v want %s %v", indexed, c.State, row.State, row.Version, row.Action, row.Actions, operation, actions)
			}
			if row.Action != detail.Action || !row.Time.Equal(detail.Time) || !slices.Equal(row.Actions, detail.Actions) {
				t.Errorf("index=%t state=%s list %s %s %v detail %s %s %v", indexed, c.State, row.Time, row.Action, row.Actions, detail.Time, detail.Action, detail.Actions)
			}
		}
	}
	check("pending", "", "approve", "reject", "information")
	act(adminID, "information", 53902)
	check("information", "information", "approve", "reject", "information")
	act(userID, "resubmit", 53903)
	check("pending", "information", "approve", "reject", "information")
	next(adminID, quotaApprove(c, 12000, 53904))
	check("fulfillment", "approve", "revert_approval", "handoff")
	act(userID, "request_cancel", 53905)
	check("pending", "approve", "approve_cancel", "reject_cancel")
	act(otherID, "reject_cancel", 53906)
	check("fulfillment", "reject_cancel", "revert_approval", "revert_cancel_review", "handoff")
	act(adminID, "revert_cancel_review", 53907)
	check("pending", "revert_cancel_review", "approve_cancel", "reject_cancel")
	act(otherID, "approve_cancel", 53908)
	check("history", "approve_cancel", "revert_cancel_review")
	for _, indexed := range []bool{false, true} {
		center.UseIndex = indexed
		for _, actor := range []string{adminID, otherID} {
			page, err := center.List(ctx, actor, reviewqueue.Filter{View: "history", Mine: true}, "")
			if err != nil || len(page.Unavailable) != 0 || len(page.Items) != 1 || page.Counts["history"] != 1 || page.Items[0].Action != "approve_cancel" {
				t.Errorf("index=%t mine=%s must retain participation and the latest decision: %v", indexed, actor, err)
			}
		}
	}
}

func TestWelfareApprovalWithdrawalIsNotHandling(t *testing.T) {
	s, _ := fixture(t)
	ctx := t.Context()
	c := quotaPending(t, s, 53921)
	for i, step := range []struct{ actor, action string }{{adminID, "information"}, {userID, "cancel"}} {
		result, err := s.Execute(ctx, step.actor, Command{Action: step.action, ID: c.ID, Version: c.Version, RequestKey: key(53922 + i), Note: "review"})
		if err != nil {
			t.Fatal(err)
		}
		if err = json.Unmarshal(result, &c); err != nil {
			t.Fatal(err)
		}
	}
	// The applicant later gains welfare management access.
	s.Corporations = func(context.Context, string) ([]Corporation, error) {
		return []Corporation{{ID: 10, Manage: true}}, nil
	}
	s.Scope = func(context.Context, string, int64, bool) (bool, error) { return true, nil }
	s.Members = func(context.Context, string, int64) ([]Character, error) {
		return []Character{{AccountID: userID, CorporationID: 10}}, nil
	}
	center := approval.NewService(nil, s.Pool)
	center.Sources = []reviewqueue.Source{{
		ID: "welfare", Access: s.ApprovalAccess, QueryAuthorized: s.ApprovalQueueAuthorized,
		Detail: s.ApprovalDetail, Snapshot: s.ApprovalSnapshot, Decorate: s.ApprovalDecorate,
	}}
	if err := approval.NewProjection(s.Pool).Reconcile(ctx, center.Sources); err != nil {
		t.Fatal(err)
	}
	detail, err := s.ApprovalDetail(ctx, userID, c.ID)
	if err != nil || detail.Action != "cancel" || !slices.Equal(detail.ProcessedBy, []string{adminID}) {
		t.Fatalf("withdrawal history action=%q handlers=%v err=%v", detail.Action, detail.ProcessedBy, err)
	}
	for _, indexed := range []bool{false, true} {
		center.UseIndex = indexed
		for _, tc := range []struct {
			actor string
			mine  bool
			want  int
		}{{userID, false, 1}, {userID, true, 0}, {adminID, true, 1}} {
			page, err := center.List(ctx, tc.actor, reviewqueue.Filter{View: "history", Mine: tc.mine}, "")
			if err != nil || len(page.Unavailable) != 0 || len(page.Items) != tc.want || page.Counts["history"] != int64(tc.want) {
				t.Fatalf("index=%t actor=%s mine=%t history=%d rows=%d err=%v", indexed, tc.actor, tc.mine, page.Counts["history"], len(page.Items), err)
			}
			if tc.want > 0 && (page.Items[0].Action != "cancel" || !page.Items[0].Time.Equal(detail.Time)) {
				t.Fatalf("withdrawal action/time lost, indexed=%t", indexed)
			}
		}
	}
}

func TestWelfareApprovalScopeRechecked(t *testing.T) {
	s, _ := fixture(t)
	ctx := t.Context()
	s.Members = func(context.Context, string, int64) ([]Character, error) {
		return []Character{{AccountID: userID, CorporationID: 10}}, nil
	}
	c := quotaPending(t, s, 53911)
	grant, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "grant", State: "completed", Keys: []string{}, Detail: raw(Detail{})})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.ApprovalDetail(ctx, adminID, grant.ID); !errors.Is(err, pgx.ErrNoRows) {
		t.Errorf("direct grant must not be an approval detail: %v", err)
	}
	if _, err := s.Read(ctx, userID, c.ID); err != nil {
		t.Errorf("applicant lost personal access: %v", err)
	}
	if _, err := s.ApprovalDetail(ctx, userID, c.ID); !errors.Is(err, pgx.ErrNoRows) {
		t.Errorf("personal access must not grant approval detail access: %v", err)
	}
	stale := reviewqueue.Access{Allowed: true, Corporations: []reviewqueue.Option{{ID: "10"}}}
	page, err := s.ApprovalQueueAuthorized(ctx, otherID, reviewqueue.Filter{View: "pending"}, reviewqueue.Position{}, 31, stale)
	if err != nil || len(page.Items) != 0 || page.Counts["pending"] != 0 {
		t.Errorf("revoked authority retained access: %d items, %v", len(page.Items), err)
	}
	s.CompensationScope = func(_ context.Context, actor string, corp int64) (bool, error) {
		return actor == otherID && corp == 10, nil
	}
	if _, err := s.ApprovalDetail(ctx, otherID, c.ID); err != nil {
		t.Errorf("compensation officer cannot view a corporation loss: %v", err)
	}
	legacy, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "alliance", State: "submitted", Keys: []string{}, Detail: raw(Detail{})})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.ApprovalDetail(ctx, otherID, legacy.ID); !errors.Is(err, pgx.ErrNoRows) {
		t.Errorf("legacy case outside compensation queue scope: %v", err)
	}
	if _, err := s.ApprovalDetail(ctx, adminID, legacy.ID); err != nil {
		t.Errorf("full welfare manager lost legacy access: %v", err)
	}
}

func TestWelfareApprovalLegacyStatus(t *testing.T) {
	s, _ := fixture(t)
	ctx := t.Context()
	s.Corporations = func(context.Context, string) ([]Corporation, error) {
		return []Corporation{{ID: 10, Name: "QA", Manage: true}}, nil
	}
	center := approval.NewService(nil, s.Pool)
	center.Sources = []reviewqueue.Source{{
		ID: "welfare", Access: s.ApprovalAccess, QueryAuthorized: s.ApprovalQueueAuthorized,
		Detail: s.ApprovalDetail, Snapshot: s.ApprovalSnapshot, Decorate: s.ApprovalDecorate,
	}}
	for _, tc := range []struct{ state, original, status string }{
		{"completed", "waiting_contract", ""}, {"cancelled", "waiting_contract", ""},
		{"completed", "finished", "finished"}, {"approved", "waiting_contract", "waiting_contract"},
		{"approved", "evidence_unavailable", "evidence_unavailable"},
	} {
		c, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "srp", State: tc.state, Keys: []string{}, Detail: raw(Detail{PaymentStatus: tc.original})})
		if err != nil {
			t.Fatal(err)
		}
		item, err := s.ApprovalDetail(ctx, adminID, c.ID)
		if err != nil || item.Status != tc.status || !strings.Contains(string(item.Payload), tc.original) {
			t.Errorf("state=%s original=%s got status=%s err=%v", tc.state, tc.original, item.Status, err)
		}
	}
	if err := approval.NewProjection(s.Pool).Reconcile(ctx, center.Sources); err != nil {
		t.Fatal(err)
	}
	for _, indexed := range []bool{false, true} {
		center.UseIndex = indexed
		for _, tc := range []struct {
			view, status string
			want         int
		}{
			{"history", "waiting_contract", 0}, {"history", "finished", 1}, {"history", "", 3},
			{"fulfillment", "waiting_contract", 1}, {"exceptions", "evidence_unavailable", 1},
		} {
			page, err := center.List(ctx, adminID, reviewqueue.Filter{View: tc.view, Status: tc.status}, "")
			if err != nil || len(page.Unavailable) != 0 || len(page.Items) != tc.want || page.Counts[tc.view] != int64(tc.want) {
				t.Errorf("index=%t view=%s status=%s got=%d count=%d err=%v", indexed, tc.view, tc.status, len(page.Items), page.Counts[tc.view], err)
			}
		}
	}
}

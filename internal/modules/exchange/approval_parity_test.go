package exchange

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/approval"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

// Compare the actual source and indexed paths using the same persisted order.
// The index stores character IDs for authorization, but the API must present
// the recipient name and the original order time, even after a later review.
func redemptionApprovalFixture(t *testing.T, owner string) (*Service, *approval.Service, int64) {
	t.Helper()
	s, _, shop := rewardFixture(t)
	claim := quote(shop, 9301)
	if owner == member {
		claim.RecipientID = 4
	}
	id, err := s.ClaimReward(context.Background(), owner, claim)
	if err != nil {
		t.Fatal(err)
	}
	center := approval.NewService(nil, s.Pool)
	center.AccessCacheTTL = 0
	center.Sources = []reviewqueue.Source{{
		ID: "exchange", Access: s.ApprovalAccess, IndexAccess: s.ApprovalIndexAccess,
		QueryAuthorized: s.ApprovalQueueAuthorized, Detail: s.ApprovalDetail,
		Snapshot: s.ApprovalSnapshot, Decorate: s.ApprovalDecorate,
	}}
	return s, center, id
}

func TestRedemptionApprovalParity(t *testing.T) {
	ctx := context.Background()
	s, center, id := redemptionApprovalFixture(t, member)
	projection := approval.NewProjection(s.Pool)
	refresh := func() {
		t.Helper()
		if err := projection.Reconcile(ctx, center.Sources); err != nil {
			t.Fatal(err)
		}
	}
	number := strconv.FormatInt(id, 10)
	check := func(actor, view string, mine bool, search string, count int64, actions ...string) {
		t.Helper()
		for _, indexed := range []bool{false, true} {
			center.UseIndex = indexed
			filter := reviewqueue.Filter{Kind: "exchange", View: view, Mine: mine, Search: search}
			page, err := center.List(ctx, actor, filter, "")
			if err != nil || len(page.Unavailable) != 0 {
				t.Fatalf("index=%v view=%s unavailable=%v err=%v", indexed, view, page.Unavailable, err)
			}
			if page.Counts[view] != count || int64(len(page.Items)) != count {
				t.Errorf("index=%v view=%s mine=%v search=%q badges=%v items=%d want %d", indexed, view, mine, search, page.Counts, len(page.Items), count)
				continue
			}
			if count == 0 {
				continue
			}
			detail, err := center.Detail(ctx, actor, "exchange", number)
			if err != nil {
				t.Fatal(err)
			}
			list := page.Items[0]
			if list.ID != id || list.Version != detail.Version || list.State != detail.State || list.Status != detail.Status ||
				list.Action != detail.Action || !list.Time.Equal(detail.Time) || list.Recipient != detail.Recipient ||
				!slices.Equal(list.Actions, actions) || !slices.Equal(detail.Actions, actions) {
				t.Errorf("index=%v view=%s list=%s/%s/%s/%v/%q/%s detail=%s/%s/%s/%v/%q/%s want actions %v",
					indexed, view, list.State, list.Status, list.Action, list.Actions, list.Recipient, list.Time,
					detail.State, detail.Status, detail.Action, detail.Actions, detail.Recipient, detail.Time, actions)
			}
			var order, full RewardOrder
			if json.Unmarshal(list.Payload, &order) != nil || json.Unmarshal(detail.Payload, &full) != nil ||
				!order.CreatedAt.Equal(full.CreatedAt) || order.RecipientName != full.RecipientName || list.Recipient != full.RecipientName {
				t.Errorf("index=%v inconsistent order summaries: %q %v vs %q %v", indexed, list.Recipient, order.CreatedAt, full.RecipientName, full.CreatedAt)
			}
		}
	}
	refresh()
	detail, err := center.Detail(ctx, manager, "exchange", number)
	if err != nil || detail.Recipient == "" {
		t.Fatalf("missing recipient: %q err=%v", detail.Recipient, err)
	}
	check(manager, "pending", false, "", 0)
	check(manager, "history", false, "", 0)
	check(manager, "fulfillment", false, detail.Recipient, 1)
	requestCancel(t, s, member, id, 9302)
	refresh()
	check(manager, "pending", false, "", 1, "cancelled", "pending")
	check(manager, "fulfillment", false, "", 0)
	decide := func(actor, state string, version int64, key int) {
		t.Helper()
		if err := s.DecideOrder(ctx, actor, id, OrderDecision{State: state, Version: version, RequestKey: rewardKey(key), Note: "review"}); err != nil {
			t.Fatal(err)
		}
		refresh()
	}
	decide(manager, "pending", 2, 9303)
	check(manager, "history", true, "", 1, "revert_cancel_review")
	check(reviewer, "history", true, "", 0)
	check(reviewer, "fulfillment", false, "", 1, "revert_cancel_review")
	decide(reviewer, "revert_cancel_review", 3, 9304)
	check(manager, "pending", false, "", 1, "cancelled", "pending")
	check(manager, "fulfillment", false, "", 0)
	check(reviewer, "history", true, "", 1, "cancelled", "pending")
	decide(manager, "pending", 4, 9305)
	// From here, rely on committed-order callbacks, not a periodic rebuild.
	refreshes := 0
	s.AfterOrderChange = func(ctx context.Context, orderID int64) {
		refreshes++
		if err := projection.RefreshItem(ctx, orderID, s.ApprovalOrderSnapshot); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = s.StartDelivery(ctx, reviewer, id, 5); err != nil {
		t.Fatal(err)
	}
	check(manager, "fulfillment", false, "", 1)
	if err = s.CheckDelivery(ctx, id); err != nil {
		t.Fatal(err)
	}
	if refreshes != 1 {
		t.Fatalf("start and unchanged poll produced %d refreshes", refreshes)
	}
	s.Contracts = func(context.Context, pgx.Tx, string, int64, string, time.Time) ([]eve.DeliveryContract, error) {
		return nil, ErrUnavailable
	}
	if err = s.CheckDelivery(ctx, id); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("expected read failure, got %v", err)
	}
	check(manager, "exceptions", false, "", 1)
	check(manager, "fulfillment", false, "", 0)
	contract := installDelivery(t, s, id, 1, "outstanding")
	contract.AcceptorID = 0
	if err = s.CheckDelivery(ctx, id); err != nil {
		t.Fatal(err)
	}
	check(manager, "history", true, "", 1)
	check(manager, "fulfillment", false, "", 0)
	check(manager, "exceptions", false, "", 0)
	contract.Status, contract.AcceptorID = "finished", 4
	if err = s.CheckDelivery(ctx, id); err != nil {
		t.Fatal(err)
	}
	check(manager, "history", true, "", 1)
	check(reviewer, "history", true, "", 1)
	check(manager, "fulfillment", false, "", 0)
	s.Bindings = func(context.Context, pgx.Tx, []int64) ([]Binding, error) { return nil, nil }
	check(manager, "history", false, "", 0)
	if _, err = center.Detail(ctx, manager, "exchange", number); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("unbound order still visible: %v", err)
	}
}

func TestRedemptionOwnerWithdrawalIsNotReview(t *testing.T) {
	ctx := context.Background()
	s, center, id := redemptionApprovalFixture(t, manager)
	projection := approval.NewProjection(s.Pool)
	if err := projection.Reconcile(ctx, center.Sources); err != nil {
		t.Fatal(err)
	}
	check := func(view string, mine bool, want int64) {
		t.Helper()
		for _, indexed := range []bool{false, true} {
			center.UseIndex = indexed
			page, err := center.List(ctx, manager, reviewqueue.Filter{Kind: "exchange", View: view, Mine: mine}, "")
			if err != nil || len(page.Unavailable) != 0 || page.Counts[view] != want || int64(len(page.Items)) != want {
				t.Errorf("index=%v view=%s mine=%v counts=%v unavailable=%v err=%v", indexed, view, mine, page.Counts, page.Unavailable, err)
			}
		}
	}
	check("fulfillment", false, 0)
	requestCancel(t, s, manager, id, 9310)
	if err := projection.Reconcile(ctx, center.Sources); err != nil {
		t.Fatal(err)
	}
	check("pending", false, 0)
	number := strconv.FormatInt(id, 10)
	if item, err := center.Detail(ctx, manager, "exchange", number); err != nil || len(item.Actions) != 0 {
		t.Fatalf("self actions %v err=%v", item.Actions, err)
	}
	if err := s.DecideOrder(ctx, manager, id, OrderDecision{State: "withdrawn", Version: 2, RequestKey: rewardKey(9311)}); err != nil {
		t.Fatal(err)
	}
	if err := projection.Reconcile(ctx, center.Sources); err != nil {
		t.Fatal(err)
	}
	check("pending", false, 0)
	check("history", false, 1)
	check("history", true, 0)
	for _, indexed := range []bool{false, true} {
		center.UseIndex = indexed
		waiting, err := center.List(ctx, reviewer, reviewqueue.Filter{Kind: "exchange", View: "history", Status: "waiting_contract"}, "")
		if err != nil || len(waiting.Unavailable) != 0 || waiting.Counts["history"] != 0 || len(waiting.Items) != 0 {
			t.Errorf("withdrawn in waiting contracts: index=%v counts=%v err=%v", indexed, waiting.Counts, err)
		}
	}
	detail, err := center.Detail(ctx, reviewer, "exchange", number)
	var order RewardOrder
	if err != nil || detail.Status != "cancelled" || json.Unmarshal(detail.Payload, &order) != nil || order.Delivery.Status != "waiting_contract" {
		t.Fatalf("cancelled status=%q source evidence=%q err=%v", detail.Status, order.Delivery.Status, err)
	}
	if _, err := center.Detail(ctx, member, "exchange", number); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("member saw another account's order: %v", err)
	}
}

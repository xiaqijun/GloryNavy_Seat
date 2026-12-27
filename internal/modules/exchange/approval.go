package exchange

import (
	"context"
	"encoding/json"
	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/exchange/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
	"strconv"
)

// ApprovalSnapshot converts source-owned redemption rows into the compact
// summary persisted by the central approval index.
func (s *Service) ApprovalSnapshot(ctx context.Context) ([]reviewqueue.Item, error) {
	return s.approvalItems(ctx, 0)
}

func (s *Service) ApprovalOrderSnapshot(ctx context.Context, id int64) (reviewqueue.Item, error) {
	if id <= 0 {
		return reviewqueue.Item{}, ErrInvalid
	}
	items, err := s.approvalItems(ctx, id)
	if err != nil {
		return reviewqueue.Item{}, err
	}
	if len(items) != 1 || items[0].ID != id {
		return reviewqueue.Item{}, pgx.ErrNoRows
	}
	return items[0], nil
}

func (s *Service) approvalItems(ctx context.Context, id int64) ([]reviewqueue.Item, error) {
	rows, err := store.SnapshotRows(ctx, s.Pool, id)
	if err != nil {
		return nil, err
	}
	out := make([]reviewqueue.Item, 0, len(rows))
	for _, r := range rows {
		when := r.OccurredAt
		if when.IsZero() {
			when = r.CreatedAt.Time
		}
		order := RewardOrder{ID: r.ID, Version: r.Version, TypeID: r.TypeID, Name: r.RewardName, Quantity: r.Quantity, Units: r.Units, RecipientID: r.RecipientID, RecipientName: r.RecipientName, CoinsMinor: r.CoinsMinor, Rate: r.IskPerCoin, Value: r.IskValue, State: r.State, Note: r.Note, CreatedAt: r.CreatedAt.Time, Reference: r.SettlementReference}
		if len(r.RewardContent) > 0 {
			var content PhysicalReward
			if json.Unmarshal(r.RewardContent, &content) == nil {
				for i := range content.Fittings {
					content.Fittings[i].Fit = nil
				}
				order.Content = &content
			}
		}
		// The compact index omits the contract evidence. Only a confirmed
		// empty array can authorize the revert action in a list summary.
		order.Delivery = store.Delivery{Started: r.DeliveryStarted, Status: r.DeliveryStatus}
		if r.EmptyEvidence {
			order.Delivery.Evidence = json.RawMessage("[]")
		}
		payload, _ := json.Marshal(order)
		status := redemptionApprovalStatus(r.State, r.DeliveryStatus)
		out = append(out, reviewqueue.Item{Source: "exchange", ID: r.ID, Version: r.Version, Account: r.AccountID.String(), ProcessedBy: r.ProcessedBy, History: r.History, Action: r.Action, Kind: "exchange", State: r.State, Status: status, Recipient: strconv.FormatInt(r.RecipientID, 10), Title: r.RewardName, Reference: r.SettlementReference, Amount: r.CoinsMinor, Unit: "coin", Time: when, Payload: payload})
	}
	return out, nil
}

func redemptionApprovalStatus(state, delivery string) string {
	if state == "cancelled" {
		return state
	}
	if delivery == "" {
		return "waiting_contract"
	}
	return delivery
}

// ApprovalDetail performs the exchange-specific single-record read used by
// the central detail endpoint. It keeps recipient authorization in exchange
// while avoiding ApprovalQueue's page query, SDE pass and counted scan.
func (s *Service) ApprovalDetail(ctx context.Context, user string, id int64) (reviewqueue.Item, error) {
	a, err := s.ApprovalIndexAccess(ctx, user)
	if err != nil || !a.Allowed {
		if err != nil {
			return reviewqueue.Item{}, err
		}
		return reviewqueue.Item{}, pgx.ErrNoRows
	}
	if id <= 0 {
		return reviewqueue.Item{}, pgx.ErrNoRows
	}
	// Match the list's latest processing event. A claim or request for
	// cancellation belongs in the timeline, not in the reviewer's action.
	rows, err := store.SnapshotRows(ctx, s.Pool, id)
	if err != nil {
		return reviewqueue.Item{}, err
	}
	if len(rows) != 1 {
		return reviewqueue.Item{}, pgx.ErrNoRows
	}
	r := rows[0]
	visible := false
	for _, binding := range a.Bindings {
		if binding.Account == r.AccountID.String() && binding.Recipient == strconv.FormatInt(r.RecipientID, 10) {
			visible = true
			break
		}
	}
	if !visible {
		return reviewqueue.Item{}, pgx.ErrNoRows
	}
	var content PhysicalReward
	if len(r.RewardContent) > 0 {
		if err := json.Unmarshal(r.RewardContent, &content); err != nil {
			return reviewqueue.Item{}, err
		}
		s.presentPhysicalForApproval(ctx, &content)
	}
	name := r.RewardName
	if name == "" && s.Names != nil {
		if names, e := s.Names.TypeNames(ctx, []int64{r.TypeID}); e == nil {
			name = names[r.TypeID].Name
		}
	}
	delivery, err := store.ReadDelivery(ctx, s.Pool, id)
	if err != nil {
		return reviewqueue.Item{}, err
	}
	history, err := store.ApprovalHistory(ctx, s.Pool, id)
	if err != nil {
		return reviewqueue.Item{}, err
	}
	order := RewardOrder{Reference: r.SettlementReference, Delivery: delivery, Content: &content, ID: r.ID, Version: r.Version, TypeID: r.TypeID, Name: name, Quantity: r.Quantity, Units: r.Units, RecipientID: r.RecipientID, RecipientName: r.RecipientName, CoinsMinor: r.CoinsMinor, Rate: r.IskPerCoin, Value: r.IskValue, State: r.State, Note: r.Note, CreatedAt: r.CreatedAt.Time}
	payload, _ := json.Marshal(order)
	if len(history) > 0 {
		var raw map[string]json.RawMessage
		if json.Unmarshal(payload, &raw) == nil {
			raw["history"], _ = json.Marshal(history)
			payload, _ = json.Marshal(raw)
		}
	}
	status := redemptionApprovalStatus(r.State, delivery.Status)
	item := reviewqueue.Item{Source: "exchange", ID: r.ID, Version: r.Version, Account: r.AccountID.String(), Kind: "exchange", State: r.State, Status: status, Recipient: r.RecipientName, Title: name, Reference: r.SettlementReference, Amount: r.CoinsMinor, Unit: "coin", Time: r.OccurredAt, Action: r.Action, History: r.History, Payload: payload}
	if err := s.ApprovalDecorate(ctx, user, &item); err != nil {
		return reviewqueue.Item{}, err
	}
	return item, nil
}

func (s *Service) ApprovalDecorate(_ context.Context, user string, item *reviewqueue.Item) error {
	if item == nil {
		return nil
	}
	var order RewardOrder
	if err := json.Unmarshal(item.Payload, &order); err != nil {
		return err
	}
	// The central index already contains the frozen display summary. Keep this
	// hook actor-specific: resolving SDE names here would turn every indexed
	// list row back into a source fan-out and make optional presentation data
	// capable of delaying the approval page.
	decorateRedemptionApproval(item, user, order)
	return nil
}

func decorateRedemptionApproval(item *reviewqueue.Item, user string, order RewardOrder) {
	// The persisted recipient is the binding key. Only replace it with the
	// frozen display name after checking the account/character scope.
	item.Recipient = order.RecipientName
	item.Actions = []string{}
	if item.Account != user && item.State == "cancel_requested" {
		item.Actions = []string{"cancelled", "pending"}
	} else if item.Account != user && item.State == "pending" && item.Action == "pending" && withdrawable(order.Delivery) {
		item.Actions = []string{"revert_cancel_review"}
	}
}

func (s *Service) ApprovalAccess(ctx context.Context, user string) (reviewqueue.Access, error) {
	out := reviewqueue.Access{Corporations: []reviewqueue.Option{}}
	if s.Administrator == nil {
		return out, nil
	}
	ok, e := s.Administrator(ctx, user)
	out.Allowed = ok
	if e != nil || !ok {
		return out, e
	}
	return out, nil
}

// ApprovalIndexAccess adds the recipient/account bindings needed to authorize
// central index rows. It is intentionally separate from ApprovalAccess so the
// initial approval context does not query every historical recipient.
func (s *Service) ApprovalIndexAccess(ctx context.Context, user string) (reviewqueue.Access, error) {
	out, e := s.ApprovalAccess(ctx, user)
	if e != nil || !out.Allowed {
		return out, e
	}
	bindings, e := s.approvalBindings(ctx)
	if e != nil {
		return out, e
	}
	for _, binding := range bindings {
		out.Bindings = append(out.Bindings, reviewqueue.Binding{Account: binding["account"], Recipient: binding["recipient"]})
	}
	out.RestrictBindings = true
	return out, nil
}
func (s *Service) ApprovalQueue(ctx context.Context, user string, f reviewqueue.Filter, p reviewqueue.Position, limit int) (reviewqueue.Page, error) {
	a, e := s.ApprovalAccess(ctx, user)
	if e != nil {
		return reviewqueue.Page{}, e
	}
	return s.approvalQueue(ctx, user, f, p, limit, a)
}

// ApprovalQueueAuthorized reuses the source authorization collected by the
// central approval queue.
func (s *Service) ApprovalQueueAuthorized(ctx context.Context, user string, f reviewqueue.Filter, p reviewqueue.Position, limit int, a reviewqueue.Access) (reviewqueue.Page, error) {
	return s.approvalQueue(ctx, user, f, p, limit, a)
}

func (s *Service) approvalQueue(ctx context.Context, user string, f reviewqueue.Filter, p reviewqueue.Position, limit int, a reviewqueue.Access) (reviewqueue.Page, error) {
	if !a.Allowed {
		return reviewqueue.Page{}, pgx.ErrNoRows
	}
	scope, e := s.approvalBindings(ctx)
	if e != nil {
		return reviewqueue.Page{}, e
	}
	raw, _ := json.Marshal(scope)
	page, e := store.Approval(ctx, s.Pool, raw, user, f, p, limit)
	if e != nil {
		return page, e
	}
	for i := range page.Items {
		v := &page.Items[i]
		var order RewardOrder
		if e = json.Unmarshal(v.Payload, &order); e != nil {
			return page, e
		}
		if order.Content != nil {
			// The frozen reward snapshot already contains IDs and quantities.
			// Resolving display names is presentation-only; a temporary SDE
			// problem must not make the entire exchange source unavailable or
			// turn a valid count into an incomplete one.
			s.presentPhysicalForApproval(ctx, order.Content)
		}
		if order.Name == "" && s.Names != nil {
			if names, err := s.Names.TypeNames(ctx, []int64{order.TypeID}); err == nil {
				order.Name = names[order.TypeID].Name
			}
		}
		v.Title = order.Name
		v.Payload, _ = json.Marshal(order)
		if f.ID > 0 {
			history, err := store.ApprovalHistory(ctx, s.Pool, v.ID)
			if err != nil {
				return page, err
			}
			var payload map[string]json.RawMessage
			if err = json.Unmarshal(v.Payload, &payload); err != nil {
				return page, err
			}
			payload["history"], _ = json.Marshal(history)
			v.Payload, _ = json.Marshal(payload)
		}
		decorateRedemptionApproval(v, user, order)
	}
	return page, nil
}

// presentPhysicalForApproval enriches an immutable reward snapshot when the
// local SDE is available. Approval reads must remain usable when that optional
// presentation lookup is temporarily unavailable.
func (s *Service) presentPhysicalForApproval(ctx context.Context, c *PhysicalReward) {
	if len(c.Items) == 0 || s.Names == nil {
		return
	}
	ids := make([]int64, 0, len(c.Items))
	for _, item := range c.Items {
		ids = append(ids, item.ID)
	}
	names, err := s.Names.TypeNames(ctx, ids)
	if err != nil {
		return
	}
	for i := range c.Items {
		if name := names[c.Items[i].ID].Name; name != "" {
			c.Items[i].Name = name
		}
	}
}

func (s *Service) ApprovalPeople(ctx context.Context, user string) ([]string, error) {
	a, e := s.ApprovalAccess(ctx, user)
	if e != nil {
		return nil, e
	}
	return s.approvalPeople(ctx, a)
}

// ApprovalPeopleAuthorized reuses the source authorization collected by the
// central approval context.
func (s *Service) ApprovalPeopleAuthorized(ctx context.Context, _ string, a reviewqueue.Access) ([]string, error) {
	return s.approvalPeople(ctx, a)
}

func (s *Service) approvalPeople(ctx context.Context, a reviewqueue.Access) ([]string, error) {
	if !a.Allowed {
		return nil, pgx.ErrNoRows
	}
	rows, e := s.approvalBindings(ctx)
	if e != nil {
		return nil, e
	}
	ids := []string{}
	seen := map[string]bool{}
	for _, r := range rows {
		if !seen[r["account"]] {
			seen[r["account"]] = true
			ids = append(ids, r["account"])
		}
	}
	return ids, nil
}

func (s *Service) approvalBindings(ctx context.Context) ([]map[string]string, error) {
	if s.Bindings == nil {
		return nil, ErrUnavailable
	}
	ids, e := store.ApprovalRecipients(ctx, s.Pool)
	if e != nil {
		return nil, e
	}
	out := []map[string]string{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, e := s.Bindings(ctx, nil, ids)
	if e != nil {
		return nil, e
	}
	for _, r := range rows {
		out = append(out, map[string]string{"account": r.UserID, "recipient": strconv.FormatInt(r.ID, 10)})
	}
	return out, nil
}

package welfare

import (
	"context"
	"encoding/json"
	"strconv"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

// ApprovalSnapshot is the source-owned compact projection consumed by the
// central approval index. It contains no actor-specific actions or names.
func (s *Service) ApprovalSnapshot(ctx context.Context) ([]reviewqueue.Item, error) {
	rows, err := store.Snapshot(ctx, s.Pool)
	if err != nil {
		return nil, err
	}
	out := make([]reviewqueue.Item, 0, len(rows))
	for _, row := range rows {
		out = append(out, welfareApprovalItem(row))
	}
	return out, nil
}

func (s *Service) notifyApprovalChange(ctx context.Context, id int64) {
	if s.AfterCaseChange != nil {
		s.AfterCaseChange(ctx, id)
	}
}

// ApprovalCaseSnapshot projects only the case summary. Source authorization
// and actor-specific actions are evaluated by the normal read path.
func (s *Service) ApprovalCaseSnapshot(ctx context.Context, id int64) (reviewqueue.Item, error) {
	row, err := store.ReadApproval(ctx, s.Pool, id)
	if err != nil {
		return reviewqueue.Item{}, err
	}
	return welfareApprovalItem(row), nil
}

func welfareApprovalItem(row store.ApprovalSnapshotRow) reviewqueue.Item {
	c := row.Case
	var d Detail
	_ = json.Unmarshal(c.Detail, &d)
	payload := approvalSummary(c, d)
	when := row.OccurredAt
	if when.IsZero() {
		when = c.CreatedAt
	}
	// Keep the source contract's empty payment status. The UI already
	// falls back to state for presentation, while the legacy approval
	// query exposes an empty status when no payment status exists.
	status := approvalPaymentStatus(c.State, d.PaymentStatus)
	title := d.Rule.ProjectName
	if title == "" && d.LossEvidence != nil {
		title = d.LossEvidence.ShipName
	}
	amount, unit := c.Award, "ISK"
	if isGrowth(c.Kind) || isActivity(c.Kind) {
		amount, unit = 0, "reward"
	}
	return reviewqueue.Item{Source: "welfare", ID: c.ID, Version: c.Version, Account: c.AccountID, ProcessedBy: row.ProcessedBy, History: row.History, Corporation: strconv.FormatInt(c.CorporationID, 10), Kind: c.Kind, State: c.State, Status: status, Recipient: d.CharacterName, Title: title, Reference: c.Reference, Amount: amount, Unit: unit, Action: row.Action, Time: when, Payload: payload}
}

// ApprovalDetail reads one welfare case directly. The old approval detail
// path called ApprovalQueue with an ID filter, which still built the complete
// member scope and counted every queue bucket before returning one row.
func (s *Service) ApprovalDetail(ctx context.Context, user string, id int64) (reviewqueue.Item, error) {
	row, err := store.ReadApproval(ctx, s.Pool, id)
	if err != nil {
		return reviewqueue.Item{}, err
	}
	// Personal case access does not imply authority over this corporation
	// or type of application in the approval center.
	// The approval queue grants compensation officers only SRP and solo
	// losses. Legacy alliance cases still require full welfare management.
	if cashLoss(row.Kind) {
		err = s.allowedLoss(ctx, user, row.CorporationID, true)
	} else {
		err = s.allowed(ctx, user, row.CorporationID, true)
	}
	if err != nil {
		return reviewqueue.Item{}, err
	}
	if err = s.member(ctx, user, row.CorporationID, row.AccountID); err != nil {
		return reviewqueue.Item{}, err
	}
	c := s.presentCases(ctx, []Case{row.Case})[0]
	var d Detail
	if err := json.Unmarshal(c.Detail, &d); err != nil {
		return reviewqueue.Item{}, err
	}
	item := reviewqueue.Item{
		Source: "welfare", ID: c.ID, Version: c.Version, Account: c.AccountID,
		Corporation: strconv.FormatInt(c.CorporationID, 10), Kind: c.Kind,
		State: c.State, Status: approvalPaymentStatus(c.State, d.PaymentStatus), Recipient: d.CharacterName,
		Title: d.Rule.ProjectName, Reference: c.Reference, Amount: c.Award,
		Unit: "ISK", Time: row.OccurredAt, History: row.History, Action: row.Action, ProcessedBy: row.ProcessedBy,
		Payload: rawJSON(c),
	}
	if isGrowth(c.Kind) || isActivity(c.Kind) {
		item.Amount, item.Unit = 0, "reward"
	}
	decorateApproval(user, &item, d)
	return item, nil
}

// The original payment evidence remains part of the case. A closed case
// cannot be waiting for a new contract, even when its legacy detail says so.
func approvalPaymentStatus(state, status string) string {
	if status == "waiting_contract" {
		switch state {
		case "completed", "cancelled", "rejected", "reversed":
			return ""
		}
	}
	return status
}

type approvalSummaryPayload struct {
	Case
	EstimatedAward int64 `json:"estimated_award_minor,omitempty"`
	// Keep payment evidence and cancellation notes out of the shared index.
	// Old snapshots without the flag cannot advertise a new delivery.
	DeliveryUnlinked     bool   `json:"delivery_unlinked,omitempty"`
	CancellationDecision string `json:"cancellation_decision,omitempty"`
}

func approvalSummary(c Case, d Detail) json.RawMessage {
	compact := d
	compact.Rule = Config{ProjectName: d.Rule.ProjectName}
	compact.LossEvidence = nil
	if d.Valuation != nil {
		v := *d.Valuation
		v.Market = nil
		v.Contract = nil
		compact.Valuation = &v
	}
	if d.Rewards != nil {
		rewards := *d.Rewards
		rewards.Fittings = make([]GrowthFitting, len(d.Rewards.Fittings))
		for i, fitting := range d.Rewards.Fittings {
			rewards.Fittings[i] = fitting
			rewards.Fittings[i].Fit = nil
		}
		compact.Rewards = &rewards
	}
	compact.Cancellation = nil
	compact.Purchase = nil
	compact.Delivery = nil
	compact.SkillEvidence = nil
	compact.FittingEvidence = nil
	compact.Evidence = ""
	compact.Description = ""
	compact.Receipt = ""
	compact.Reviewer = ""
	compact.Executor = ""
	compact.ReviewNote = ""
	c.Detail = rawJSON(compact)
	c.Keys = nil
	var estimate int64
	if isSuper(c.Kind) && d.Purchase != nil && (c.State == "submitted" || c.State == "information" || c.State == "external") {
		estimate, _ = capitalAward(c.Kind, d.BaseMinor, d.Rule)
	}
	summary := approvalSummaryPayload{Case: c, EstimatedAward: estimate}
	summary.DeliveryUnlinked = (c.State == "approved" || c.State == "executing") && d.Delivery == nil
	if d.Cancellation != nil {
		summary.CancellationDecision = d.Cancellation.Decision
	}
	return rawJSON(summary)
}

// ApprovalDecorate restores only actor-specific presentation and actions
// after an item has been read from the shared index.
func (s *Service) ApprovalDecorate(ctx context.Context, user string, item *reviewqueue.Item) error {
	if item == nil {
		return nil
	}
	var c approvalSummaryPayload
	if err := json.Unmarshal(item.Payload, &c); err != nil {
		return err
	}
	var d Detail
	if err := json.Unmarshal(c.Detail, &d); err != nil {
		return err
	}
	if d.Cancellation == nil && c.CancellationDecision != "" {
		d.Cancellation = &Cancellation{Decision: c.CancellationDecision}
	}
	decorateApprovalState(user, item, d, c.DeliveryUnlinked && d.Delivery == nil)
	return nil
}

func decorateApproval(user string, item *reviewqueue.Item, d Detail) {
	decorateApprovalState(user, item, d, d.Delivery == nil)
}

func decorateApprovalState(user string, item *reviewqueue.Item, d Detail, unlinked bool) {
	if d.LossEvidence != nil {
		item.Title = d.LossEvidence.ShipName
	}
	item.Actions = []string{}
	if item.Account != user && item.Kind != "grant" {
		switch item.State {
		case "submitted", "information", "external":
			item.Actions = []string{"approve", "reject", "information"}
			if item.Kind == "alliance" {
				item.Actions = append(item.Actions, "external")
			}
		case "cancel_requested":
			item.Actions = []string{"approve_cancel", "reject_cancel"}
		case "approved", "executing":
			item.Actions = []string{"revert_approval"}
			if d.Cancellation != nil && d.Cancellation.Decision == "rejected" {
				item.Actions = append(item.Actions, "revert_cancel_review")
			}
			switch {
			case !automaticFulfillment(item.Kind):
				if item.State == "approved" {
					item.Actions = append(item.Actions, "execute", "void")
				} else if unlinked {
					item.Actions = append(item.Actions, "complete")
				}
			case !unlinked:
				// Existing contracts must complete through the original evidence.
			case isGrowth(item.Kind) && coinOnly(d):
				item.Actions = append(item.Actions, "release_coins")
			case !coinOnly(d) && (d.PaymentStatus == "" || d.PaymentStatus == "waiting_contract"):
				item.Actions = append(item.Actions, "handoff")
			}
		case "rejected":
			item.Actions = []string{"revert_approval"}
		case "cancelled":
			if d.Cancellation != nil && d.Cancellation.Decision == "approved" {
				item.Actions = []string{"revert_cancel_review"}
			}
		}
	}
}

func (s *Service) ApprovalAccess(ctx context.Context, user string) (reviewqueue.Access, error) {
	out, e := s.ApprovalContextAccess(ctx, user)
	if e != nil {
		return out, e
	}
	for _, corp := range out.Corporations {
		if s.Members == nil {
			continue
		}
		if out.AccountsByCorporation == nil {
			out.AccountsByCorporation = map[string][]string{}
		}
		id, _ := strconv.ParseInt(corp.ID, 10, 64)
		members, err := s.Members(ctx, user, id)
		if err != nil {
			return out, err
		}
		accounts := make([]string, 0, len(members))
		for _, member := range members {
			accounts = append(accounts, member.AccountID)
		}
		out.AccountsByCorporation[corp.ID] = accounts
	}
	return out, nil
}

// ApprovalContextAccess is the lightweight shell scope. It deliberately does
// not load the member account set; the full list scope is read only when the
// applicant filter or indexed list requires it.
func (s *Service) ApprovalContextAccess(ctx context.Context, user string) (reviewqueue.Access, error) {
	out := reviewqueue.Access{Corporations: []reviewqueue.Option{}}
	corps, e := s.Corporations(ctx, user)
	if e != nil {
		return out, e
	}
	for _, c := range corps {
		if c.Manage || c.Compensate {
			out.Allowed = true
			id := strconv.FormatInt(c.ID, 10)
			out.Corporations = append(out.Corporations, reviewqueue.Option{ID: id, Name: c.Name})
			if !c.Manage {
				if out.KindsByCorporation == nil {
					out.KindsByCorporation = make(map[string][]string)
				}
				out.KindsByCorporation[id] = []string{"srp", "solo"}
			}
		}
	}
	return out, nil
}
func (s *Service) ApprovalQueue(ctx context.Context, user string, f reviewqueue.Filter, p reviewqueue.Position, limit int) (reviewqueue.Page, error) {
	access, e := s.ApprovalAccess(ctx, user)
	if e != nil {
		return reviewqueue.Page{}, e
	}
	return s.approvalQueue(ctx, user, f, p, limit, access)
}

// ApprovalQueueAuthorized reuses the source authorization collected by the
// central approval queue. The access result is still checked before any data
// is read, while avoiding a second full corporation scope lookup.
func (s *Service) ApprovalQueueAuthorized(ctx context.Context, user string, f reviewqueue.Filter, p reviewqueue.Position, limit int, access reviewqueue.Access) (reviewqueue.Page, error) {
	return s.approvalQueue(ctx, user, f, p, limit, access)
}

func (s *Service) approvalQueue(ctx context.Context, user string, f reviewqueue.Filter, p reviewqueue.Position, limit int, access reviewqueue.Access) (reviewqueue.Page, error) {
	if !access.Allowed {
		return reviewqueue.Page{}, pgx.ErrNoRows
	}
	scope := []map[string]string{}
	for _, corp := range access.Corporations {
		if f.Corporation != "" && f.Corporation != corp.ID {
			continue
		}
		id, _ := strconv.ParseInt(corp.ID, 10, 64)
		full, e := s.Scope(ctx, user, id, true)
		if e != nil {
			return reviewqueue.Page{}, e
		}
		lossOnly := false
		if !full && s.CompensationScope != nil {
			lossOnly, e = s.CompensationScope(ctx, user, id)
			if e != nil {
				return reviewqueue.Page{}, e
			}
		}
		if !full && !lossOnly {
			continue
		}
		members, e := s.Members(ctx, user, id)
		if e != nil {
			return reviewqueue.Page{}, e
		}
		seen := map[string]bool{}
		for _, m := range members {
			if !seen[m.AccountID] {
				seen[m.AccountID] = true
				row := map[string]string{"corporation": corp.ID, "account": m.AccountID}
				if lossOnly {
					row["loss_only"] = "true"
				}
				scope = append(scope, row)
			}
		}
	}
	raw, _ := json.Marshal(scope)
	page, e := store.Approval(ctx, s.Pool, raw, user, f, p, limit)
	if e != nil {
		return page, e
	}
	cases := make([]Case, len(page.Items))
	for i := range page.Items {
		if e = json.Unmarshal(page.Items[i].Payload, &cases[i]); e != nil {
			return page, e
		}
	}
	cases = s.presentCases(ctx, cases)
	for i := range page.Items {
		v := &page.Items[i]
		c := cases[i]
		v.Payload = rawJSON(c)
		var d Detail
		if e = json.Unmarshal(c.Detail, &d); e != nil {
			return page, e
		}
		if isGrowth(c.Kind) || isActivity(c.Kind) {
			v.Unit = "reward"
			v.Amount = 0
		}
		decorateApproval(user, v, d)
	}
	return page, nil
}
func rawJSON(v any) json.RawMessage { b, _ := json.Marshal(v); return b }

func (s *Service) ApprovalPeople(ctx context.Context, user string) ([]string, error) {
	a, e := s.ApprovalAccess(ctx, user)
	if e != nil {
		return nil, e
	}
	return s.approvalPeople(ctx, user, a)
}

// ApprovalPeopleAuthorized reuses the source authorization collected by the
// central approval context.
func (s *Service) ApprovalPeopleAuthorized(ctx context.Context, user string, a reviewqueue.Access) ([]string, error) {
	return s.approvalPeople(ctx, user, a)
}

func (s *Service) approvalPeople(ctx context.Context, user string, a reviewqueue.Access) ([]string, error) {
	if !a.Allowed {
		return nil, pgx.ErrNoRows
	}
	seen := map[string]bool{}
	ids := []string{}
	if a.AccountsByCorporation != nil {
		for _, accounts := range a.AccountsByCorporation {
			for _, id := range accounts {
				if !seen[id] {
					seen[id] = true
					ids = append(ids, id)
				}
			}
		}
		return ids, nil
	}
	for _, c := range a.Corporations {
		id, _ := strconv.ParseInt(c.ID, 10, 64)
		members, e := s.Members(ctx, user, id)
		if e != nil {
			return nil, e
		}
		for _, m := range members {
			if !seen[m.AccountID] {
				seen[m.AccountID] = true
				ids = append(ids, m.AccountID)
			}
		}
	}
	return ids, nil
}

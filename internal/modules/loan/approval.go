package loan

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

// Refresh the shared read model only after a successful business commit.
// Personal loans are never part of the corporation approval queue.
func (s *Service) notifyApprovalChange(ctx context.Context, id int64, lenderKind string) {
	if lenderKind == "corporation" && s.AfterCaseChange != nil {
		s.AfterCaseChange(ctx, id)
	}
}

// ApprovalCaseSnapshot supplies the same actor-independent item as a full
// refresh. Only the host's projector uses it, never an HTTP detail route.
func (s *Service) ApprovalCaseSnapshot(ctx context.Context, id int64) (reviewqueue.Item, error) {
	c, err := store.ApprovalCase(ctx, s.db(), id)
	if err != nil {
		return reviewqueue.Item{}, err
	}
	return loanApprovalItem(c)
}

// ApprovalSnapshot converts loan-owned cases into the compact rows indexed by
// the approval center. Only corporation lender pools enter this source.
func (s *Service) ApprovalSnapshot(ctx context.Context) ([]reviewqueue.Item, error) {
	rows, err := store.SnapshotCases(ctx, s.db())
	if err != nil {
		return nil, err
	}
	out := make([]reviewqueue.Item, 0, len(rows))
	for _, c := range rows {
		item, err := loanApprovalItem(c)
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, nil
}

func loanApprovalItem(c store.ApprovalSnapshotRow) (reviewqueue.Item, error) {
	if c.LenderKind != "corporation" || c.CorporationID == nil {
		return reviewqueue.Item{}, pgx.ErrNoRows
	}
	payload, err := json.Marshal(struct {
		ID                int64      `json:"id,string"`
		PublicID          string     `json:"public_id"`
		Version           int64      `json:"version,string"`
		PoolID            int64      `json:"pool_id,string"`
		PoolName          string     `json:"pool_name"`
		CorporationID     *int64     `json:"corporation_id,string"`
		BorrowerAccountID string     `json:"borrower_account_id"`
		BorrowerCharacter int64      `json:"borrower_character_id,string"`
		PrincipalMinor    int64      `json:"principal_minor"`
		InterestMinor     int64      `json:"interest_minor"`
		TotalDueMinor     int64      `json:"total_due_minor"`
		Installments      int        `json:"installment_count"`
		IntervalDays      int        `json:"interval_days"`
		FirstDueAt        *time.Time `json:"first_due_at"`
		RequestedDueAt    *time.Time `json:"requested_due_at"`
		State             string     `json:"state"`
		ReviewNote        string     `json:"review_note"`
		CreatedAt         time.Time  `json:"created_at"`
	}{c.ID, c.PublicID, c.Version, c.PoolID, c.PoolName, c.CorporationID, c.BorrowerAccountID, c.BorrowerCharacterID, c.PrincipalMinor, c.InterestMinor, c.TotalDueMinor, c.InstallmentCount, c.IntervalDays, c.FirstDueAt, c.RequestedDueAt, c.State, c.ReviewNote, c.CreatedAt})
	if err != nil {
		return reviewqueue.Item{}, err
	}
	item := reviewqueue.Item{
		Source: "loan", ID: c.ID, Version: c.Version, Account: c.BorrowerAccountID,
		ProcessedBy: c.ProcessedBy, History: c.History, Action: c.Action,
		Corporation: strconv.FormatInt(*c.CorporationID, 10), Kind: "loan", State: c.State, Status: c.State,
		Recipient: strconv.FormatInt(c.BorrowerCharacterID, 10), Title: c.PoolName, Reference: c.PublicID,
		Amount: c.PrincipalMinor, Unit: "isk", Time: c.OccurredAt, Payload: payload,
	}
	if c.CanRevert {
		item.Actions = []string{"revert_review"}
	}
	return item, nil
}

// ApprovalDetail must use the current loan even between projection refreshes.
// The ordinary loan detail also accepts the borrower, so its authorization is
// insufficient here. Only management of this case's corporation grants access.
func (s *Service) ApprovalDetail(ctx context.Context, user string, id int64) (reviewqueue.Item, error) {
	c, err := store.ApprovalCase(ctx, s.db(), id)
	if err != nil {
		return reviewqueue.Item{}, err
	}
	ok, err := s.canManage(ctx, user, store.Pool{ID: c.PoolID, LenderKind: c.LenderKind, CorporationID: c.CorporationID})
	if err != nil {
		return reviewqueue.Item{}, err
	}
	if !ok {
		return reviewqueue.Item{}, pgx.ErrNoRows
	}
	item, err := loanApprovalItem(c)
	if err != nil {
		return reviewqueue.Item{}, err
	}
	if err := s.ApprovalDecorate(ctx, user, &item); err != nil {
		return reviewqueue.Item{}, err
	}
	return item, nil
}

func (s *Service) ApprovalDecorate(_ context.Context, user string, item *reviewqueue.Item) error {
	if item == nil {
		return nil
	}
	// A state alone is not evidence that no payment has been registered.
	// Older projections without the positive check cannot advertise reversion.
	canRevert := slices.Contains(item.Actions, "revert_review")
	item.Actions = []string{}
	if item.Account == user {
		return nil
	}
	switch item.State {
	case "submitted":
		item.Actions = []string{"approve", "reject"}
	case "approved", "rejected":
		if canRevert {
			item.Actions = []string{"revert_review"}
		}
	}
	return nil
}

// ApprovalAccess exposes only corporation pools to the central, read-only
// approval queue. Personal lender decisions remain in the loan module.
func (s *Service) ApprovalAccess(ctx context.Context, user string) (reviewqueue.Access, error) {
	out := reviewqueue.Access{Corporations: []reviewqueue.Option{}}
	pools, err := store.ListAllPools(ctx, s.db())
	if err != nil {
		return out, err
	}
	seen := map[string]bool{}
	for _, p := range pools {
		if p.LenderKind != "corporation" || p.CorporationID == nil {
			continue
		}
		ok, err := s.canManage(ctx, user, p)
		if err != nil {
			return out, err
		}
		if !ok {
			continue
		}
		id := strconv.FormatInt(*p.CorporationID, 10)
		if seen[id] {
			continue
		}
		seen[id] = true
		out.Allowed = true
		out.Corporations = append(out.Corporations, reviewqueue.Option{ID: id, Name: fmt.Sprintf("%s（%s）", id, p.Name)})
	}
	return out, nil
}

// ApprovalPeopleAuthorized returns account IDs only from the same corporation
// loans visible in the queue. The host resolves account nicknames separately.
func (s *Service) ApprovalPeopleAuthorized(ctx context.Context, _ string, a reviewqueue.Access) ([]string, error) {
	if !a.Allowed {
		return nil, pgx.ErrNoRows
	}
	corporations := make([]int64, 0, len(a.Corporations))
	for _, c := range a.Corporations {
		id, err := strconv.ParseInt(c.ID, 10, 64)
		if err != nil || id <= 0 {
			return nil, pgx.ErrNoRows
		}
		corporations = append(corporations, id)
	}
	return store.ApprovalBorrowers(ctx, s.db(), corporations)
}

func (s *Service) ApprovalQueue(ctx context.Context, user string, f reviewqueue.Filter, p reviewqueue.Position, limit int) (reviewqueue.Page, error) {
	a, err := s.ApprovalAccess(ctx, user)
	if err != nil {
		return reviewqueue.Page{}, err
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
	scope := make([]map[string]string, 0, len(a.Corporations))
	for _, c := range a.Corporations {
		if f.Corporation != "" && f.Corporation != c.ID {
			continue
		}
		scope = append(scope, map[string]string{"corporation": c.ID})
	}
	raw, _ := json.Marshal(scope)
	return reviewqueue.Read(ctx, s.Pool, `
 SELECT c.id,
 coalesce(a.created_at,c.updated_at,c.created_at) moment,
 CASE WHEN c.state='submitted' THEN 'pending' ELSE 'history' END bucket,
 (a.actor_id IS NOT NULL OR c.state<>'submitted') history,
 coalesce(a.actor_id::text,'') processed_by,
 jsonb_build_object(
   'id',c.id::text,'version',c.version::text,'account_id',c.borrower_account_id::text,
   'corporation_id',p.corporation_id::text,'kind','loan','state',c.state,'status',c.state,
   'recipient',c.borrower_character_id::text,'title',p.name,'reference',c.public_id,
   'amount_minor',c.principal_minor,'unit','isk','action',coalesce(a.action,''),
   'actions',CASE WHEN c.borrower_account_id=$2::uuid THEN '[]'::jsonb WHEN c.state='submitted' THEN '["approve","reject"]'::jsonb WHEN `+store.ApprovalRevertibleSQL+` THEN '["revert_review"]'::jsonb ELSE '[]'::jsonb END,
   'payload',jsonb_build_object('id',c.id::text,'public_id',c.public_id,'version',c.version::text,
     'pool_id',c.pool_id::text,'pool_name',p.name,'corporation_id',p.corporation_id::text,
     'borrower_account_id',c.borrower_account_id::text,'borrower_character_id',c.borrower_character_id::text,
     'principal_minor',c.principal_minor,'interest_minor',c.interest_minor,'total_due_minor',c.total_due_minor,
     'installment_count',c.installment_count,'interval_days',c.interval_days,'first_due_at',c.first_due_at,'requested_due_at',c.requested_due_at,
     'state',c.state,'review_note',c.review_note,'created_at',c.created_at)) item
 FROM loan_cases c
 JOIN loan_pools p ON p.id=c.pool_id
 LEFT JOIN LATERAL (
   SELECT actor_id, action, created_at FROM loan_audit
   WHERE case_id=c.id AND action IN ('review','revert_review') ORDER BY id DESC LIMIT 1
 ) a ON true
 WHERE p.lender_kind='corporation'
 AND EXISTS(SELECT 1 FROM jsonb_array_elements($1::jsonb) scope WHERE scope->>'corporation'=p.corporation_id::text)
 `, raw, user, f, p, limit, "loan")
}

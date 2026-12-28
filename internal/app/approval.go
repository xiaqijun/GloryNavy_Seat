package app

import (
	"context"
	"log/slog"
	"net/http"
	"slices"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"glorynavy.local/seat/internal/modules/approval"
	"glorynavy.local/seat/internal/modules/exchange"
	"glorynavy.local/seat/internal/modules/identity"
	"glorynavy.local/seat/internal/modules/loan"
	"glorynavy.local/seat/internal/modules/welfare"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

func approvalHandler(pool *pgxpool.Pool, dualRead bool, indexAccounts []string, enabled []string, names func(context.Context, []string) (map[string]string, error), w *welfare.Service, e *exchange.Service, l *loan.Service) (approval.Handler, *approval.Projection, error) {
	s := approval.NewService(names, pool)
	s.DualRead = dualRead
	s.IndexAccounts = indexAccounts
	if slices.Contains(enabled, "welfare") {
		s.Sources = append(s.Sources, reviewqueue.Source{ID: "welfare", Capabilities: reviewqueue.Capabilities{Approve: true, Reject: true, CancelReview: true, Fulfill: true, CorporationFilter: true, ApplicantFilter: true, Amount: true, DetailKind: "welfare"}, Access: w.ApprovalAccess, ContextAccess: w.ApprovalContextAccess, Query: w.ApprovalQueue, QueryAuthorized: w.ApprovalQueueAuthorized, Detail: w.ApprovalDetail, People: w.ApprovalPeople, PeopleAuthorized: w.ApprovalPeopleAuthorized, Snapshot: w.ApprovalSnapshot, Decorate: w.ApprovalDecorate})
	}
	if slices.Contains(enabled, "exchange") {
		s.Sources = append(s.Sources, reviewqueue.Source{ID: "exchange", Capabilities: reviewqueue.Capabilities{CancelReview: true, CorporationFilter: false, ApplicantFilter: true, Amount: true, DetailKind: "exchange"}, Access: e.ApprovalAccess, IndexAccess: e.ApprovalIndexAccess, Query: e.ApprovalQueue, QueryAuthorized: e.ApprovalQueueAuthorized, Detail: e.ApprovalDetail, People: e.ApprovalPeople, PeopleAuthorized: e.ApprovalPeopleAuthorized, Snapshot: e.ApprovalSnapshot, Decorate: e.ApprovalDecorate})
	}
	if slices.Contains(enabled, "loan") {
		s.Sources = append(s.Sources, reviewqueue.Source{ID: "loan", Capabilities: reviewqueue.Capabilities{Approve: true, Reject: true, CorporationFilter: true, ApplicantFilter: true, Amount: true, DetailKind: "loan"}, Access: l.ApprovalAccess, Query: l.ApprovalQueue, QueryAuthorized: l.ApprovalQueueAuthorized, Detail: l.ApprovalDetail, PeopleAuthorized: l.ApprovalPeopleAuthorized, Snapshot: l.ApprovalSnapshot, Decorate: l.ApprovalDecorate})
	}
	if err := reviewqueue.ValidateSources(s.Sources); err != nil {
		return approval.Handler{}, nil, err
	}
	projection := approval.NewProjection(pool)
	s.UseIndex = pool != nil && slices.Contains(enabled, "approval")
	s.IndexReady = projection.Ready
	if s.UseIndex && w != nil && slices.Contains(enabled, "welfare") {
		if !slices.Contains(enabled, "exchange") {
			e = nil
		}
		wireWelfareApprovalRefresh(s, projection, w, e)
	}
	if s.UseIndex && l != nil && slices.Contains(enabled, "loan") {
		l.AfterCaseChange = func(ctx context.Context, id int64) {
			ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
			defer cancel()
			if err := projection.RefreshItem(ctx, id, l.ApprovalCaseSnapshot); err != nil {
				slog.Warn("approval loan refresh deferred to reconciliation", "case_id", id)
			}
		}
	}
	s.RefreshProjection = func(ctx context.Context, source reviewqueue.Source) error {
		if pool == nil {
			return nil
		}
		return projection.Reconcile(ctx, []reviewqueue.Source{source})
	}
	h := approval.Handler{Service: s, User: func(r *http.Request) string { return identity.Principal(r.Context()).UserID }}
	if w != nil {
		h.RestrictActions = w.RestrictMergedActions
	}
	return h, projection, nil
}

func wireWelfareApprovalRefresh(center *approval.Service, projection *approval.Projection, w *welfare.Service, e *exchange.Service) {
	w.AfterCaseChange = func(ctx context.Context, id int64) {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
		defer cancel()
		if err := projection.RefreshItem(ctx, id, w.ApprovalCaseSnapshot); err != nil {
			slog.Warn("approval welfare refresh deferred to reconciliation", "case_id", id)
		}
	}
	w.AfterSettlementChange = func(ctx context.Context, items []welfare.SettlementInputItem) {
		refs := make([]approval.ItemRefresh, 0, len(items))
		hasExchange := false
		for _, item := range items {
			ref := approval.ItemRefresh{Source: item.Source, ID: item.ID}
			switch item.Source {
			case "welfare":
				ref.Read = w.ApprovalCaseSnapshot
			case "exchange":
				if e == nil {
					continue
				}
				ref.Read = e.ApprovalOrderSnapshot
				hasExchange = true
			default:
				slog.Warn("unrecognized approval settlement source")
				return
			}
			refs = append(refs, ref)
		}
		if hasExchange {
			// Exchange access includes recipients derived from current orders.
			defer center.InvalidateAccess()
		}
		// Bound the whole batch, including any retry, independently of the
		// caller's connection. The business transaction has already committed.
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
		defer cancel()
		if err := projection.RefreshItems(ctx, refs); err != nil {
			slog.Warn("approval settlement refresh deferred to reconciliation", "count", len(refs))
		}
	}
}

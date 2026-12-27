package approval

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"glorynavy.local/seat/internal/modules/approval/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

// Projection owns only the central list read model. Source modules continue
// to own details and decisions and expose snapshots through the host-registered
// reviewqueue.Source contract.
type Projection struct {
	Index    store.Index
	Interval time.Duration
	mu       sync.Mutex
	ready    atomic.Bool
}

func NewProjection(pool *pgxpool.Pool) *Projection {
	return &Projection{Index: store.Index{Pool: pool}, Interval: 2 * time.Minute}
}

// Ready becomes true only after a complete pass. A manual, one-source
// refresh cannot turn on indexed reads for the other sources.
func (p *Projection) Ready() bool { return p.ready.Load() }

func (p *Projection) Run(ctx context.Context, sources []reviewqueue.Source) {
	if p == nil || p.Index.Pool == nil {
		return
	}
	ticker := time.NewTicker(p.Interval)
	defer ticker.Stop()
	for {
		if err := p.Reconcile(ctx, sources); err != nil {
			if ctx.Err() == nil {
				slog.Warn("approval projection reconcile failed", "error", err)
			}
		} else {
			p.ready.Store(true)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (p *Projection) Reconcile(ctx context.Context, sources []reviewqueue.Source) error {
	// Serialize snapshot collection as well as replacement: a snapshot taken
	// before a decision must never overwrite a refresh taken after it.
	p.mu.Lock()
	defer p.mu.Unlock()
	var failures []error
	for _, source := range sources {
		if source.Snapshot == nil {
			continue
		}
		started, err := p.Index.MarkSource(ctx, source.ID)
		if err != nil {
			failures = append(failures, err)
			continue
		}
		items, err := source.Snapshot(ctx)
		if err != nil {
			_ = p.Index.FailSource(ctx, source.ID, started, err.Error())
			failures = append(failures, fmt.Errorf("%s snapshot: %w", source.ID, err))
			continue
		}
		if err = p.Index.PublishSource(ctx, source.ID, started, items); err != nil {
			_ = p.Index.FailSource(ctx, source.ID, started, err.Error())
			failures = append(failures, fmt.Errorf("%s replace: %w", source.ID, err))
		}
	}
	return errors.Join(failures...)
}

// RefreshItem shares the reconciliation lock so an older full snapshot cannot
// replace a newer item. The caller bounds the wait after the business commit.
func (p *Projection) RefreshItem(ctx context.Context, id int64, read func(context.Context, int64) (reviewqueue.Item, error)) error {
	if !p.mu.TryLock() {
		ticker := time.NewTicker(10 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-ticker.C:
			}
			if p.mu.TryLock() {
				break
			}
		}
	}
	defer p.mu.Unlock()
	item, err := read(ctx, id)
	if err != nil {
		return err
	}
	return p.Index.UpsertItem(ctx, item)
}

func scopes(access map[string]reviewqueue.Access) []store.Scope {
	out := make([]store.Scope, 0, len(access))
	for source, a := range access {
		if !a.Allowed {
			continue
		}
		bindings := make([]store.Binding, 0, len(a.Bindings))
		for _, binding := range a.Bindings {
			bindings = append(bindings, store.Binding{Account: binding.Account, Recipient: binding.Recipient})
		}
		if len(a.Corporations) == 0 {
			out = append(out, store.Scope{Source: source, All: !a.RestrictBindings, Bindings: bindings, RestrictBindings: a.RestrictBindings})
			continue
		}
		for _, corp := range a.Corporations {
			accounts := a.Accounts
			if a.AccountsByCorporation != nil {
				accounts = a.AccountsByCorporation[corp.ID]
			}
			kinds, restricted := a.KindsByCorporation[corp.ID]
			out = append(out, store.Scope{
				Source: source, Corporation: corp.ID,
				Accounts: accounts, RestrictAccounts: a.AccountsByCorporation != nil,
				Bindings: bindings, RestrictBindings: a.RestrictBindings,
				Kinds: kinds, RestrictKinds: restricted,
			})
		}
	}
	return out
}

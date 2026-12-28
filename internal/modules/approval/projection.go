package approval

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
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

// ItemRefresh reads an actor-independent snapshot from the owning module.
// Read must be safe to repeat if a different server publishes concurrently.
type ItemRefresh struct {
	Source string
	ID     int64
	Read   func(context.Context, int64) (reviewqueue.Item, error)
}

// RefreshItem retains compatibility with callbacks that identify their
// source only in the result. A retry must still identify the same source.
func (p *Projection) RefreshItem(ctx context.Context, id int64, read func(context.Context, int64) (reviewqueue.Item, error)) error {
	return p.refreshItems(ctx, []ItemRefresh{{ID: id, Read: read}}, true)
}

// RefreshItems publishes every affected summary or none. The caller bounds
// the wait after the business commit. No business writes are retried here.
func (p *Projection) RefreshItems(ctx context.Context, refs []ItemRefresh) error {
	return p.refreshItems(ctx, refs, false)
}

func (p *Projection) refreshItems(ctx context.Context, refs []ItemRefresh, inferSource bool) error {
	if len(refs) == 0 {
		return nil
	}
	type key struct {
		source string
		id     int64
	}
	seen := make(map[key]bool, len(refs))
	ids := make([]int64, len(refs))
	for i, ref := range refs {
		k := key{ref.Source, ref.ID}
		if ref.ID <= 0 || ref.Read == nil || (!inferSource && strings.TrimSpace(ref.Source) == "") || seen[k] {
			return errors.New("invalid approval refresh target")
		}
		seen[k] = true
		ids[i] = ref.ID
	}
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
	var inferred string
	for attempt := 0; attempt < 2; attempt++ {
		stamp, err := p.Index.RefreshStamp(ctx, ids)
		if err != nil {
			return err
		}
		items := make([]reviewqueue.Item, len(refs))
		for i, ref := range refs {
			if err := ctx.Err(); err != nil {
				return err
			}
			item, err := ref.Read(ctx, ref.ID)
			if err != nil {
				return err
			}
			want := ref.Source
			if inferSource {
				if inferred == "" {
					inferred = item.Source
				}
				want = inferred
			}
			if strings.TrimSpace(item.Source) == "" || item.Source != want || item.ID != ref.ID {
				return errors.New("approval refresh target mismatch")
			}
			items[i] = item
		}
		if err = p.Index.PublishItems(ctx, stamp, items); !errors.Is(err, store.ErrRefreshSuperseded) {
			return err
		}
	}
	return store.ErrRefreshSuperseded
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

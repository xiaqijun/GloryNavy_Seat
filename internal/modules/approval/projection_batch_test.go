package approval

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"glorynavy.local/seat/internal/modules/approval/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
	"glorynavy.local/seat/internal/testutil"
)

func TestProjectionRefreshOrdering(t *testing.T) {
	config := testutil.Database(t).Config()
	config.MaxConns = 1
	config.MinConns = 0
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	db, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	a, b := NewProjection(db), NewProjection(db)
	const account = "11111111-1111-4111-8111-111111111111"
	item := func(source, status string) reviewqueue.Item {
		return reviewqueue.Item{Source: source, ID: 7, Version: 3, Account: account,
			State: "pending", Status: status, Kind: source, Time: time.Now()}
	}
	one := func(source, status string) ItemRefresh {
		return ItemRefresh{Source: source, ID: 7, Read: func(context.Context, int64) (reviewqueue.Item, error) {
			return item(source, status), nil
		}}
	}
	check := func(t *testing.T, source, want string) {
		t.Helper()
		var status string
		err := db.QueryRow(ctx, "SELECT status FROM approval_items WHERE source=$1 AND source_id=7", source).Scan(&status)
		if want == "" && errors.Is(err, pgx.ErrNoRows) {
			return
		}
		if err != nil || status != want {
			t.Fatalf("%s status %q, want %q: %v", source, status, want, err)
		}
	}
	const old, latest = "waiting_contract", "awaiting_acceptance"
	t.Run("same version item on another server", func(t *testing.T) {
		if err := a.RefreshItem(ctx, 7, one("exchange", old).Read); err != nil {
			t.Fatal(err)
		}
		reads := 0
		err := a.RefreshItem(ctx, 7, func(ctx context.Context, id int64) (reviewqueue.Item, error) {
			reads++
			if reads == 1 {
				return item("exchange", old), b.RefreshItem(ctx, id, one("exchange", latest).Read)
			}
			return item("exchange", latest), nil
		})
		if err != nil || reads != 2 {
			t.Fatalf("reads %d: %v", reads, err)
		}
		check(t, "exchange", latest)
	})
	t.Run("same version batch retries all sources", func(t *testing.T) {
		reads := 0
		refs := []ItemRefresh{one("welfare", old), one("exchange", old)}
		refs[0].Read = func(ctx context.Context, id int64) (reviewqueue.Item, error) {
			reads++
			if reads == 1 {
				err := b.RefreshItems(ctx, []ItemRefresh{one("exchange", latest), one("welfare", latest)})
				return item("welfare", old), err
			}
			return item("welfare", latest), nil
		}
		refs[1].Read = func(context.Context, int64) (reviewqueue.Item, error) {
			return item("exchange", latest), nil
		}
		if err := a.RefreshItems(ctx, refs); err != nil || reads != 2 {
			t.Fatalf("reads %d: %v", reads, err)
		}
		check(t, "exchange", latest)
		check(t, "welfare", latest)
	})
	t.Run("late read after full removal", func(t *testing.T) {
		reads := 0
		err := a.RefreshItem(ctx, 7, func(ctx context.Context, id int64) (reviewqueue.Item, error) {
			reads++
			if reads == 1 {
				return item("exchange", old), b.Index.ReplaceSource(ctx, "exchange", nil)
			}
			return reviewqueue.Item{}, pgx.ErrNoRows
		})
		if !errors.Is(err, pgx.ErrNoRows) || reads != 2 {
			t.Fatalf("reads %d: %v", reads, err)
		}
		check(t, "exchange", "")
	})
	t.Run("one retry under continuous publication", func(t *testing.T) {
		reads := 0
		err := a.RefreshItem(ctx, 7, func(ctx context.Context, id int64) (reviewqueue.Item, error) {
			reads++
			return item("exchange", old), b.RefreshItem(ctx, id, one("exchange", latest).Read)
		})
		if !errors.Is(err, store.ErrRefreshSuperseded) || reads != 2 {
			t.Fatalf("reads %d: %v", reads, err)
		}
		check(t, "exchange", latest)
	})
	t.Run("source and write failures roll back the batch", func(t *testing.T) {
		if err := a.RefreshItems(ctx, []ItemRefresh{one("welfare", old), one("exchange", old)}); err != nil {
			t.Fatal(err)
		}
		bad := one("exchange", latest)
		for _, sourceError := range []error{pgx.ErrNoRows, nil} {
			bad.Read = func(context.Context, int64) (reviewqueue.Item, error) {
				v := item("exchange", latest)
				v.Account = "invalid"
				return v, sourceError
			}
			if err := a.RefreshItems(ctx, []ItemRefresh{one("welfare", latest), bad}); err == nil {
				t.Fatal("batch succeeded with a failed item")
			}
			check(t, "exchange", old)
			check(t, "welfare", old)
		}
	})
}

func TestProjectionRefreshTargets(t *testing.T) {
	p := NewProjection(nil)
	read := func(context.Context, int64) (reviewqueue.Item, error) {
		return reviewqueue.Item{ID: 7, Source: "exchange"}, nil
	}
	ref := ItemRefresh{Source: "exchange", ID: 7, Read: read}
	for _, refs := range [][]ItemRefresh{
		{ref, ref}, {{Source: "welfare", ID: 7, Read: read}}, {{Source: "exchange", ID: 8, Read: read}},
		{{Source: " ", ID: 7, Read: read}}, {{ID: 7, Read: read}}, {{Source: "exchange", ID: -1, Read: read}},
		{{Source: "exchange", ID: 7}},
	} {
		if err := p.RefreshItems(t.Context(), refs); err == nil || errors.Is(err, store.ErrUnavailable) {
			t.Fatalf("invalid refresh reached publication: %v", err)
		}
	}
	if err := p.RefreshItem(t.Context(), 8, read); err == nil || errors.Is(err, store.ErrUnavailable) {
		t.Fatalf("wrong single ID reached publication: %v", err)
	}
}

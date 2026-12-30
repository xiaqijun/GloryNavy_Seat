package fittings

import (
	"bytes"
	"context"
	"testing"

	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/fittings/internal/store"
	"glorynavy.local/seat/internal/testutil"
)

func TestStaleGameSavePersistsUnknownWithoutResending(t *testing.T) {
	ctx := context.Background()
	pool := testutil.Database(t)
	const key = "abaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	s := &Service{Pool: pool, Names: libraryNames{}}
	s.Administrator = func(context.Context, string) (bool, error) { return true, nil }
	s.LibraryCorporations = func(context.Context, string) ([]LibraryCorporation, error) {
		return []LibraryCorporation{{ID: 900}}, nil
	}
	s.Own = func(context.Context, string) ([]Character, error) { return []Character{{ID: 123}, {ID: 124}}, nil }
	s.GameSave = func(context.Context, string, int64, eve.GameFitting) eve.FittingWriteResult {
		t.Fatal("ambiguous ESI write retried")
		return eve.FittingWriteResult{}
	}
	entry, err := s.LibraryImport(ctx, admin, 0, LibraryEdit{CorporationID: 900, RequestKey: key, EFT: "[Rifter, Test]\nDamage Control II"}, false)
	if err != nil {
		t.Fatal(err)
	}
	sending, send, err := store.ReserveSend(ctx, pool, owner, key, 123, entry.ID, entry.Version)
	if err != nil || !send || sending.State != "sending" {
		t.Fatal("initial reservation failed", err)
	}
	if _, err = pool.Exec(ctx, "UPDATE fittings_game_saves SET created_at=now()-interval '2 minutes' WHERE id=$1", sending.ID); err != nil {
		t.Fatal(err)
	}
	for _, requestKey := range []string{key, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"} {
		result, err := s.SaveToGame(ctx, owner, entry.ID, entry.Version, 123, requestKey)
		if err != nil || result.ID != sending.ID || result.State != "unknown" || result.Reason != "confirmation_required" {
			t.Fatal("stale reservation must not authorize another write", result, err)
		}
	}
	var persisted bool
	if err = pool.QueryRow(ctx, "SELECT state='unknown' AND reason='confirmation_required' FROM fittings_game_saves WHERE id=$1", sending.ID).Scan(&persisted); err != nil || !persisted {
		t.Fatal("ambiguous state was not persisted", err)
	}

	t.Run("late completion agrees with the recovered reservation", func(t *testing.T) {
		const lateKey = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
		var recovered store.GameSave
		sent := false
		s.GameSave = func(ctx context.Context, user string, char int64, _ eve.GameFitting) eve.FittingWriteResult {
			if sent {
				t.Fatal("duplicate ESI write while recovering a delayed request")
			}
			sent = true
			// A duplicate request recovers the reservation before ESI replies.
			if _, err := pool.Exec(ctx, "UPDATE fittings_game_saves SET created_at=now()-interval '2 minutes' WHERE account_id=$1 AND request_key=$2", user, lateKey); err != nil {
				t.Fatal(err)
			}
			var err error
			recovered, err = s.SaveToGame(ctx, user, entry.ID, entry.Version, char, lateKey)
			if err != nil || recovered.State != "unknown" || recovered.Reason != "confirmation_required" {
				t.Fatal("duplicate did not recover the delayed request", recovered, err)
			}
			return eve.FittingWriteResult{State: "saved", ID: 999}
		}
		late, err := s.SaveToGame(ctx, owner, entry.ID, entry.Version, 124, lateKey)
		if err != nil || late != recovered {
			t.Fatal("late response disagreed with the recovered reservation", late, err)
		}
	})
}

func TestStaleGameSaveMergeRequiresNoManualResubmission(t *testing.T) {
	ctx := context.Background()
	pool := testutil.Database(t)
	const key = "acaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	s := &Service{Pool: pool}
	job, send, err := store.ReserveSend(ctx, pool, owner, key, 123, 1, 1)
	if err != nil || !send {
		t.Fatal(err)
	}
	merge := func(apply bool) ([]byte, error) {
		tx, err := pool.Begin(ctx)
		if err != nil {
			return nil, err
		}
		defer tx.Rollback(ctx)
		summary, err := s.MergeAccountTx(ctx, tx, owner, other, apply)
		if err != nil {
			return nil, err
		}
		return summary, tx.Commit(ctx)
	}
	if _, err = merge(false); err == nil {
		t.Fatal("active save did not prevent merge")
	}
	if _, err = pool.Exec(ctx, "UPDATE fittings_game_saves SET created_at=now()-interval '2 minutes' WHERE id=$1", job.ID); err != nil {
		t.Fatal(err)
	}
	preview, err := merge(false)
	if err != nil {
		t.Fatal("interrupted write blocked merge indefinitely", err)
	}
	confirmed, err := merge(true)
	if err != nil || !bytes.Equal(preview, confirmed) {
		t.Fatal("merge preview fingerprint did not remain stable", err)
	}
	var retained bool
	if err = pool.QueryRow(ctx, `SELECT account_id=$2 AND original_account_id=$3 AND state='unknown' AND reason='confirmation_required'
		FROM fittings_game_saves WHERE id=$1`, job.ID, other, owner).Scan(&retained); err != nil || !retained {
		t.Fatal("merge lost the uncertain outcome or original owner", err)
	}
	if result, retry, err := store.ReserveSend(ctx, pool, other, key, 123, 1, 1); err != nil || retry || result.State != "unknown" {
		t.Fatal("merge enabled another write", err)
	}
}

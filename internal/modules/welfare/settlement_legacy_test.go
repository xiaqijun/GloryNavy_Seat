package welfare

import (
	"context"
	"errors"
	"testing"

	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

// Goose 56 batches predate merged references. Seed their original shape so
// these tests exercise the per-item path, not a newly created merged batch.
func TestLegacySettlementRecovery(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	var seq int
	batch := func(t *testing.T) int64 {
		t.Helper()
		seq++
		var id int64
		if err := s.Pool.QueryRow(ctx, `INSERT INTO welfare_contract_settlement_batches
			(request_key,actor_id,note,total_count) VALUES($1,$2,'',1) RETURNING id`,
			key(9600+seq), adminID).Scan(&id); err != nil {
			t.Fatal(err)
		}
		if _, err := s.Pool.Exec(ctx, `INSERT INTO welfare_contract_settlement_items
			(batch_id,source,source_id) VALUES($1,'exchange',$2)`, id, seq); err != nil {
			t.Fatal(err)
		}
		return id
	}
	run := func(t *testing.T, id int64) {
		t.Helper()
		if _, err := s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_batches SET next_run_at=now() WHERE id=$1", id); err != nil {
			t.Fatal(err)
		}
		if err := s.ProcessSettlementBatch(ctx, id); err != nil {
			t.Fatal(err)
		}
	}
	check := func(t *testing.T, id int64, batchState, itemState string, failures int) {
		t.Helper()
		b, err := store.SettlementBatchByID(ctx, s.Pool, id)
		if err != nil {
			t.Fatal(err)
		}
		items, err := store.SettlementItems(ctx, s.Pool, id)
		if err != nil || len(items) != 1 {
			t.Fatalf("items %v, err %v", items, err)
		}
		if b.State != batchState || items[0].State != itemState || items[0].Attempts != failures ||
			b.SettlementReference != "" || (b.CompletedCount == 1) != (batchState == "completed") ||
			(b.FailedCount == 1) != (batchState == "failed") {
			t.Fatalf("batch=%+v item=%+v", b, items[0])
		}
	}

	t.Run("three waits then completion", func(t *testing.T) {
		id := batch(t)
		calls := 0
		s.ExchangeDelivery = func(context.Context, int64) error { calls++; return nil }
		s.ExchangeSettlementComplete = func(context.Context, int64) (bool, error) { return calls >= 4, nil }
		for range 3 {
			run(t, id)
		}
		check(t, id, "processing", "pending", 0)
		run(t, id)
		run(t, id)
		check(t, id, "completed", "completed", 0)
		if calls != 4 {
			t.Fatalf("checks=%d", calls)
		}
	})

	t.Run("existing blocked items recover", func(t *testing.T) {
		s.ExchangeDelivery = func(context.Context, int64) error { return nil }
		s.ExchangeSettlementComplete = func(context.Context, int64) (bool, error) { return true, nil }
		for _, state := range []string{"pending", "processing"} {
			id := batch(t)
			if _, err := s.Pool.Exec(ctx, `UPDATE welfare_contract_settlement_items
				SET state=$2,attempts=3,updated_at=now()-interval '6 minutes' WHERE batch_id=$1`, id, state); err != nil {
				t.Fatal(err)
			}
			run(t, id)
			check(t, id, "completed", "completed", 0)
		}
	})

	t.Run("only failed checks exhaust retries", func(t *testing.T) {
		id := batch(t)
		calls := 0
		s.ExchangeDelivery = func(context.Context, int64) error {
			calls++
			return errors.New("contract lookup failed")
		}
		s.ExchangeSettlementComplete = func(context.Context, int64) (bool, error) { return false, nil }
		for range 4 {
			run(t, id)
		}
		check(t, id, "failed", "failed", 3)
		if calls != 3 {
			t.Fatalf("checks=%d", calls)
		}
	})

	t.Run("live lease and late worker", func(t *testing.T) {
		id := batch(t)
		calls := 0
		var newerVersion int64
		s.ExchangeSettlementComplete = func(context.Context, int64) (bool, error) { return true, nil }
		s.ExchangeDelivery = func(context.Context, int64) error {
			calls++
			if calls != 1 {
				return nil
			}
			// Interleave another scan while this claim is live, then model
			// worker loss, delayed recovery and a late failed response.
			if err := s.ProcessSettlementBatch(ctx, id); err != nil {
				t.Fatal(err)
			}
			check(t, id, "processing", "processing", 0)
			if _, err := s.Pool.Exec(ctx, `UPDATE welfare_contract_settlement_items
				SET updated_at=now()-interval '6 minutes' WHERE batch_id=$1`, id); err != nil {
				t.Fatal(err)
			}
			run(t, id)
			check(t, id, "completed", "completed", 0)
			b, err := store.SettlementBatchByID(ctx, s.Pool, id)
			if err != nil {
				t.Fatal(err)
			}
			newerVersion = b.Version
			return errors.New("late response")
		}
		run(t, id)
		check(t, id, "completed", "completed", 0)
		b, err := store.SettlementBatchByID(ctx, s.Pool, id)
		if err != nil || calls != 2 || b.Version != newerVersion {
			t.Fatalf("checks=%d version=%d want=%d err=%v", calls, b.Version, newerVersion, err)
		}
	})
}

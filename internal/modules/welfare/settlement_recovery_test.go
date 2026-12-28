package welfare

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func TestSettlementReplacementRequiresLockedRetirement(t *testing.T) {
	originalID, recipientID := int64(28580), int64(123)
	b := store.SettlementBatch{AccountID: userID, SettlementReference: "BATCH-20260101-000001",
		CreatedAt: time.Now().Add(-time.Hour), ContractID: &originalID, ContractRecipientID: &recipientID,
		RecipientIDs: []byte("[123]"), DeliveryStatus: store.SettlementAwaitingAcceptance, ISKMinor: 10000}
	replacement := eve.DeliveryContract{ID: originalID + 1, Type: "item_exchange", Title: b.SettlementReference,
		IssuerID: 456, AssigneeID: recipientID, AcceptorID: recipientID, Price: "0", Reward: "100", ItemsReady: true,
		Status: "finished", Issued: b.CreatedAt.Add(time.Minute), Completed: time.Now().Format(time.RFC3339Nano), ContentToken: "replacement"}
	original := eve.DeliveryContract{ID: originalID, Title: b.SettlementReference, AssigneeID: recipientID,
		Issued: b.CreatedAt, Status: "cancelled"}
	s := Service{}
	s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
		return map[int64]string{123: userID, 456: adminID}, nil
	}
	for _, scenario := range []string{"gone", "different owner", "old contract", "retired"} {
		t.Run(scenario, func(t *testing.T) {
			rows := []eve.DeliveryContract{replacement, original}
			switch scenario {
			case "gone":
				rows = rows[:1]
			case "different owner":
				rows[1].AssigneeID++
			case "old contract":
				rows[1].Issued = b.CreatedAt.Add(-time.Hour)
			}
			s.PaymentContracts = func(context.Context, pgx.Tx, string, int64, string, time.Time) ([]eve.DeliveryContract, error) {
				return rows, nil
			}
			got, err := s.lockedSettlementContract(t.Context(), nil, b, []string{b.SettlementReference}, replacement, adminID)
			if scenario == "retired" {
				if err != nil || got.ID != replacement.ID {
					t.Fatal("verified replacement rejected", got.ID, err)
				}
			} else if !errors.Is(err, ErrConflict) || got.ID != 0 {
				t.Fatal("accepted replacement without original retirement", got.ID, err)
			}
		})
	}
}

func TestSettlementKeepsVerifiedContractUntilRetired(t *testing.T) {
	s, coins := fixture(t)
	ctx := t.Context()
	s.ClaimDelivery = eve.ClaimDeliveryTx
	s.SettlementCompleteTx = s.CompleteMergedDeliveryTx
	s.ExchangeSettlementCompleteTx = coins.CompleteMergedDeliveryTx
	s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
		return map[int64]string{123: userID, 456: adminID, 789: userID}, nil
	}
	s.PaymentSync = func(context.Context, string, int64, time.Time) (eve.ContractSyncHealth, error) {
		return eve.ContractSyncReady, nil
	}
	s.PaymentCandidates = func(context.Context, string, int64, time.Time, []int64) ([]eve.DeliveryContract, bool, error) {
		return nil, false, nil
	}
	for n, scenario := range []string{"empty", "other retired", "different live", "different finished", "verified retirement", "incomplete original", "retirement disappeared"} {
		t.Run(scenario, func(t *testing.T) {
			mainID := int64(123)
			s.MainCharacterID = func(context.Context, string) (int64, error) { return mainID, nil }
			var scan []eve.DeliveryContract
			s.PaymentContracts = func(_ context.Context, tx pgx.Tx, account string, recipient int64, ref string, _ time.Time) ([]eve.DeliveryContract, error) {
				if account != userID || recipient != 123 {
					t.Fatalf("unexpected scope %s/%d", account, recipient)
				}
				if testSingleLossLookup(ref) {
					return nil, nil
				}
				if tx != nil && scenario == "retirement disappeared" && len(scan) == 2 {
					return scan[1:], nil
				}
				return scan, nil
			}
			row, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved",
				Award: 10000, Detail: raw(Detail{CharacterID: 123}), Keys: []string{}})
			if err != nil {
				t.Fatal(err)
			}
			v, err := s.CreateSettlementBatch(ctx, adminID, SettlementInput{RequestKey: key(28500 + n),
				Items: []SettlementInputItem{{Source: "welfare", ID: row.ID}}})
			if err != nil {
				t.Fatal(err)
			}
			b := v.Batch
			original := eve.DeliveryContract{ID: int64(28500 + n*10), Type: "item_exchange", Title: b.SettlementReference,
				IssuerID: 456, AssigneeID: 123, Price: "0", Reward: "100", ItemsReady: true, Status: "outstanding",
				Issued: b.CreatedAt, ContentToken: "initial"}
			process := func(contracts ...eve.DeliveryContract) {
				t.Helper()
				scan = contracts
				if _, err := s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_batches SET next_run_at=now() WHERE id=$1", b.ID); err != nil {
					t.Fatal(err)
				}
				if err := s.ProcessSettlementBatch(ctx, b.ID); err != nil {
					t.Fatal(err)
				}
			}
			assertHeld := func() {
				t.Helper()
				view, err := s.SettlementBatch(ctx, adminID, b.ID)
				got := view.Batch
				if err != nil || got.ContractID == nil || *got.ContractID != original.ID ||
					got.ContractRecipientID == nil || *got.ContractRecipientID != 123 || got.CompletedCount != 0 ||
					got.DeliveryStatus != store.SettlementAwaitingAcceptance || string(got.RecipientIDs) != "[123]" {
					t.Fatalf("lost verified contract or recipient: %+v %v", got, err)
				}
				item, err := store.Read(ctx, s.Pool, row.ID)
				if err != nil || item.State != "approved" || item.Version != row.Version {
					t.Fatal("original order changed", item, err)
				}
				var claimed bool
				err = s.Pool.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM eve_delivery_claims WHERE contract_id IN ($1,$2))", original.ID, original.ID+1).Scan(&claimed)
				if err != nil || claimed {
					t.Fatal("unexpected contract claim", claimed, err)
				}
			}
			process(original)
			assertHeld()
			replacement := original
			replacement.ID++
			replacement.ContentToken = "replacement"
			finish := func(c eve.DeliveryContract) eve.DeliveryContract {
				c.Status, c.AcceptorID = "finished", c.AssigneeID
				c.Completed = c.Issued.Add(time.Second).Format(time.RFC3339Nano)
				return c
			}
			expected := original
			switch scenario {
			case "empty":
				mainID = 789
				process()
			case "other retired":
				replacement.Status = "deleted"
				process(replacement)
			case "different live":
				process(replacement)
			case "different finished":
				process(finish(replacement))
			case "incomplete original":
				partial := original
				partial.ItemsReady = false
				process(partial)
				assertHeld()
				process(finish(replacement))
			case "retirement disappeared":
				dead := original
				dead.Status = "cancelled"
				process(dead, replacement)
				assertHeld()
				process(finish(replacement))
			case "verified retirement":
				original.Status = "cancelled"
				process(original)
				retired, err := s.SettlementBatch(ctx, adminID, b.ID)
				if err != nil || retired.Batch.DeliveryStatus != "contract_cancelled" {
					t.Fatal("retirement not recognized", retired, err)
				}
				expected = replacement
			}
			if scenario != "verified retirement" {
				assertHeld()
			}
			process(finish(expected))
			process(finish(expected))
			var claims, audits int
			err = s.Pool.QueryRow(ctx, "SELECT count(*) FROM eve_delivery_claims WHERE contract_id=$1 AND module='welfare' AND reference_id=$2", expected.ID, b.ID).Scan(&claims)
			if err != nil || claims != 1 {
				t.Fatal("expected one verified claim", claims, err)
			}
			err = s.Pool.QueryRow(ctx, "SELECT count(*) FROM welfare_audit WHERE case_id=$1 AND action='delivery_check'", row.ID).Scan(&audits)
			if err != nil || audits != 1 {
				t.Fatal("expected one delivery audit", audits, err)
			}
		})
	}
}

func TestSettlementRetryProtectsMixedLegacyBatch(t *testing.T) {
	s, _ := fixture(t)
	s.ExchangeSettlementAccount = func(context.Context, int64) (string, error) { return userID, nil }
	ctx := t.Context()
	var id int64
	err := s.Pool.QueryRow(ctx, `INSERT INTO welfare_contract_settlement_batches(request_key,actor_id,note,total_count)
		VALUES($1,$2,'',3) RETURNING id`, key(28610), adminID).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Pool.Exec(ctx, `INSERT INTO welfare_contract_settlement_items(batch_id,source,source_id,state,attempts)
		VALUES($1,'exchange',28611,'failed',1),($1,'exchange',28612,'failed',3)`, id); err != nil {
		t.Fatal(err)
	}
	if err = s.RetrySettlementBatch(ctx, adminID, id); !errors.Is(err, ErrConflict) {
		t.Fatal("incomplete batch accepted", err)
	}
	if _, err = s.Pool.Exec(ctx, `INSERT INTO welfare_contract_settlement_items(batch_id,source,source_id,state)
		VALUES($1,'exchange',28613,'processing')`, id); err != nil {
		t.Fatal(err)
	}
	if err = s.RetrySettlementBatch(ctx, adminID, id); !errors.Is(err, ErrConflict) {
		t.Fatal("running batch accepted", err)
	}
	if _, err = s.Pool.Exec(ctx, `UPDATE welfare_contract_settlement_items SET state='completed' WHERE batch_id=$1 AND state='processing'`, id); err != nil {
		t.Fatal(err)
	}
	if err = s.RetrySettlementBatch(ctx, adminID, id); err != nil {
		t.Fatal(err)
	}
	if err = s.RetrySettlementBatch(ctx, adminID, id); !errors.Is(err, ErrConflict) {
		t.Fatal("duplicate retry accepted", err)
	}
	items, err := store.SettlementItems(ctx, s.Pool, id)
	if err != nil || len(items) != 3 || items[0].State != "pending" || items[0].Attempts != 1 ||
		items[1].State != "failed" || items[1].Attempts != 3 || items[2].State != "completed" {
		t.Fatal("unexpected retry effect", items, err)
	}
}

func TestSettlementRetryRequiresRecoverableFailure(t *testing.T) {
	s, _ := fixture(t)
	s.ExchangeSettlementAccount = func(context.Context, int64) (string, error) { return userID, nil }
	ctx := t.Context()
	var batchID int64
	err := s.Pool.QueryRow(ctx, "INSERT INTO welfare_contract_settlement_batches(request_key,actor_id,note,total_count) VALUES($1,$2,'',1) RETURNING id", key(28600), adminID).Scan(&batchID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Pool.Exec(ctx, "INSERT INTO welfare_contract_settlement_items(batch_id,source,source_id) VALUES($1,'exchange',28600)", batchID); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		state, item string
		attempts    int
		retry       bool
	}{
		{"processing", "processing", 0, false},
		{"failed", "failed", 3, false},
		{"processing", "failed", 2, true},
	} {
		t.Run(tc.state+" "+tc.item, func(t *testing.T) {
			if _, err := s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_batches SET state=$2,next_run_at=now()+interval '5 minutes' WHERE id=$1", batchID, tc.state); err != nil {
				t.Fatal(err)
			}
			if _, err := s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_items SET state=$2,attempts=$3 WHERE batch_id=$1", batchID, tc.item, tc.attempts); err != nil {
				t.Fatal(err)
			}
			before, err := store.SettlementBatchByID(ctx, s.Pool, batchID)
			if err != nil {
				t.Fatal(err)
			}
			retryErr := s.RetrySettlementBatch(ctx, adminID, batchID)
			after, err := store.SettlementBatchByID(ctx, s.Pool, batchID)
			if err != nil {
				t.Fatal(err)
			}
			entries, err := store.SettlementItems(ctx, s.Pool, batchID)
			if err != nil || len(entries) != 1 || entries[0].Attempts != tc.attempts {
				t.Fatal(entries, err)
			}
			if tc.retry {
				if retryErr != nil || after.State != "pending" || entries[0].State != "pending" || after.Version != before.Version+1 {
					t.Fatal("retry failed", retryErr, after, entries)
				}
			} else if !errors.Is(retryErr, ErrConflict) || before.State != after.State || before.Version != after.Version ||
				!before.NextRunAt.Equal(after.NextRunAt) || entries[0].State != tc.item {
				t.Fatal("retry without any recoverable item mutated the batch", retryErr, before, after)
			}
		})
	}
}

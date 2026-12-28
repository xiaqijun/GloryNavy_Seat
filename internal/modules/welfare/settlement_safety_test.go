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

func TestSettlementUncertainOriginalBlocksNewReference(t *testing.T) {
	s, coins := fixture(t)
	ctx := t.Context()
	s.ClaimDelivery = eve.ClaimDeliveryTx
	s.SettlementCompleteTx = s.CompleteMergedDeliveryTx
	s.ExchangeSettlementCompleteTx = coins.CompleteMergedDeliveryTx
	main := int64(123)
	s.MainCharacterID = func(context.Context, string) (int64, error) { return main, nil }
	s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
		return map[int64]string{123: userID, 456: adminID, 789: userID}, nil
	}
	s.PaymentSync = func(context.Context, string, int64, time.Time) (eve.ContractSyncHealth, error) {
		return eve.ContractSyncReady, nil
	}
	s.PaymentCandidates = func(context.Context, string, int64, time.Time, []int64) ([]eve.DeliveryContract, bool, error) {
		return nil, false, nil
	}
	row, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved",
		Award: 10000, Detail: raw(Detail{CharacterID: 123}), Keys: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	v, err := s.CreateSettlementBatch(ctx, adminID, SettlementInput{RequestKey: key(28700),
		Items: []SettlementInputItem{{Source: "welfare", ID: row.ID}}})
	if err != nil {
		t.Fatal(err)
	}
	b := v.Batch
	const legacy = "BATCH-20261013-4D12658A-3998-4E78-B853-7E31D991529A"
	if _, err := s.Pool.Exec(ctx, `INSERT INTO welfare_contract_settlement_reference_repairs(batch_id,previous_reference,replacement_reference,operator_label,reason) VALUES($1,$2,$3,'test','legacy repair')`, b.ID, legacy, b.SettlementReference); err != nil {
		t.Fatal(err)
	}
	original := eve.DeliveryContract{ID: 28701, Type: "item_exchange", Title: legacy[:50], IssuerID: 456, AssigneeID: 123,
		Price: "0", Reward: "100", ItemsReady: true, Status: "outstanding", Issued: b.CreatedAt, ContentToken: "initial"}
	replacement := original
	replacement.ID, replacement.Title, replacement.Status = 28702, b.SettlementReference, "finished"
	replacement.AcceptorID, replacement.Completed, replacement.ContentToken = 123, b.CreatedAt.Add(time.Second).Format(time.RFC3339Nano), "new"
	var includeReplacement bool
	var lockedStatus string
	s.PaymentContracts = func(_ context.Context, tx pgx.Tx, account string, recipient int64, ref string, _ time.Time) ([]eve.DeliveryContract, error) {
		if account != userID || recipient != 123 {
			t.Fatal("scan lost original recipient")
		}
		switch {
		case ref == legacy:
			c := original
			if tx != nil && lockedStatus != "" {
				c.Status = lockedStatus
			}
			return []eve.DeliveryContract{c}, nil
		case ref == b.SettlementReference && includeReplacement:
			return []eve.DeliveryContract{replacement}, nil
		default:
			return nil, nil
		}
	}
	run := func() error {
		t.Helper()
		if _, err := s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_batches SET next_run_at=now() WHERE id=$1", b.ID); err != nil {
			t.Fatal(err)
		}
		return s.ProcessSettlementBatch(ctx, b.ID)
	}
	if err := run(); err != nil {
		t.Fatal(err)
	}
	main = 789
	for _, status := range []string{"failed", "reversed", "unknown", "finished_issuer"} {
		original.Status = status
		if err := run(); err != nil {
			t.Fatal(err)
		}
		view, err := s.SettlementBatch(ctx, adminID, b.ID)
		if err != nil || view.Batch.ContractID == nil || *view.Batch.ContractID != original.ID ||
			string(view.Batch.RecipientIDs) != "[123]" || view.Batch.DeliveryStatus == store.SettlementAwaitingAcceptance ||
			view.DuplicateCheck == nil || view.DuplicateCheck.State != "suspected" ||
			len(view.DuplicateCheck.Candidates) != 1 || view.DuplicateCheck.Candidates[0].Match != "reference" {
			t.Fatalf("unsafe %s progress: %+v %+v %v", status, view.Batch, view.DuplicateCheck, err)
		}
	}
	includeReplacement = true
	original.Status = "failed"
	if err := run(); err != nil {
		t.Fatal(err)
	}
	original.Status, lockedStatus = "deleted", "reversed"
	if err := run(); !errors.Is(err, ErrConflict) {
		t.Fatal("accepted reversal inside settlement transaction", err)
	}
	var claims int
	if err := s.Pool.QueryRow(ctx, "SELECT count(*) FROM eve_delivery_claims").Scan(&claims); err != nil || claims != 0 {
		t.Fatal("premature claim", claims, err)
	}
	unchanged, err := store.Read(ctx, s.Pool, row.ID)
	if err != nil || unchanged.Version != row.Version || unchanged.State != "approved" {
		t.Fatal("premature completion", err)
	}
	lockedStatus = ""
	if err := run(); err != nil {
		t.Fatal(err)
	}
	got, err := store.SettlementBatchByID(ctx, s.Pool, b.ID)
	if err != nil || got.State != "completed" || got.ContractID == nil || *got.ContractID != replacement.ID {
		t.Fatal("verified deletion did not permit replacement", err)
	}
}

func TestSettlementNoMismatchedMainName(t *testing.T) {
	b := store.SettlementBatch{AccountID: userID, SettlementReference: "BATCH-20261228-000001", RecipientIDs: raw([]int64{123})}
	main := int64(123)
	s := Service{
		MainCharacterID: func(context.Context, string) (int64, error) { return main, nil },
		MainCharacterName: func(context.Context, string) (string, error) {
			main = 789
			return "Next", nil
		},
		Characters: func(context.Context, string) ([]Character, error) {
			return []Character{{ID: 123, Name: "Original", AccountID: userID}, {ID: 789, Name: "Next", AccountID: userID}}, nil
		},
	}
	for _, pinned := range []bool{false, true} {
		main = 123
		if pinned {
			id, recipient := int64(900), int64(123)
			b.ContractID, b.ContractRecipientID, b.DeliveryStatus = &id, &recipient, store.SettlementAwaitingAcceptance
		}
		got, err := s.settlementBatchForRead(t.Context(), b)
		if err != nil || string(got.RecipientIDs) == "[123]" && string(got.RecipientNames) == `["Next"]` {
			t.Errorf("mixed recipient snapshot pinned=%t: %s %s %v", pinned, got.RecipientIDs, got.RecipientNames, err)
		}
	}
	b.ContractID, b.ContractRecipientID, b.DeliveryStatus, main = nil, nil, "", 0
	got, err := s.settlementBatchForRead(t.Context(), b)
	if err != nil || string(got.RecipientIDs) != "[]" || len(got.RecipientNames) != 0 {
		t.Fatal("stale recipient when no main", string(got.RecipientIDs), string(got.RecipientNames), err)
	}
}

func TestSettlementRecipientAdminCannotRetry(t *testing.T) {
	ctx := t.Context()
	s, _ := fixture(t)
	s.Administrator = func(_ context.Context, id string) (bool, error) { return id == adminID || id == userID, nil }
	s.MainCharacterID = func(context.Context, string) (int64, error) { return 123, nil }
	b, err := store.CreateSettlementBatch(ctx, s.Pool, adminID, key(28703), "", userID, "BATCH-20261228-000003", 10000,
		raw([]int{}), raw([]int64{123}), []store.SettlementSelection{{Source: "welfare", SourceID: 567}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Pool.Exec(ctx, `UPDATE welfare_contract_settlement_items SET state='failed',attempts=1 WHERE batch_id=$1`, b.ID); err != nil {
		t.Fatal(err)
	}
	view, err := s.SettlementBatch(ctx, userID, b.ID)
	if err != nil || view.Batch.ID != b.ID || view.DuplicateCheck != nil || string(view.Batch.RecipientIDs) != "[]" {
		t.Error("expected read-only self detail", err)
	}
	if err := s.RetrySettlementBatch(ctx, userID, b.ID); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatal("administrator retried own delivery", err)
	}
	unchanged, err := store.SettlementBatchByID(ctx, s.Pool, b.ID)
	if err != nil || unchanged.Version != b.Version {
		t.Fatal("self retry wrote progress", err)
	}
	if err := s.RetrySettlementBatch(ctx, adminID, b.ID); err != nil {
		t.Fatal("another administrator could not retry", err)
	}
}

func TestSettlementLegacyRetryInspectsActualOwners(t *testing.T) {
	s, _ := fixture(t)
	ctx := t.Context()
	s.Administrator = func(_ context.Context, id string) (bool, error) {
		return id == adminID || id == otherID || id == userID, nil
	}
	row, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved",
		Award: 10000, Detail: raw(Detail{CharacterID: 123}), Keys: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	var id int64
	err = s.Pool.QueryRow(ctx, `INSERT INTO welfare_contract_settlement_batches(request_key,actor_id,note,total_count)
		VALUES($1,$2,'',2) RETURNING id`, key(28704), adminID).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.Pool.Exec(ctx, `INSERT INTO welfare_contract_settlement_items(batch_id,source,source_id,state,attempts)
		VALUES($1,'welfare',$2,'failed',1),($1,'exchange',28705,'failed',1)`, id, row.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.RetrySettlementBatch(ctx, adminID, id); !errors.Is(err, ErrSettlement) {
		t.Fatal("unavailable exchange owner lookup must not allow partial retry", err)
	}
	s.ExchangeSettlementAccount = func(context.Context, int64) (string, error) { return otherID, nil }
	for _, actor := range []string{userID, otherID} {
		if err := s.RetrySettlementBatch(ctx, actor, id); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatal("retry by source owner succeeded", actor, err)
		}
	}
	if err := s.RetrySettlementBatch(ctx, adminID, id); err != nil {
		t.Fatal("unrelated administrator could not retry", err)
	}
	items, err := store.SettlementItems(ctx, s.Pool, id)
	if err != nil || len(items) != 2 || items[0].State != "pending" || items[1].State != "pending" {
		t.Fatal("mixed retry changed only part of the batch", items, err)
	}
}

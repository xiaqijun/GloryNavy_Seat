package welfare

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func TestSettlementDuplicateReview(t *testing.T) {
	ctx := context.Background()
	s, _ := fixture(t)
	main := int64(123)
	owners := map[int64]string{123: userID, 789: userID}
	s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
		return owners, nil
	}
	s.MainCharacterID = func(context.Context, string) (int64, error) { return main, nil }
	input := SettlementInput{RequestKey: key(19884)}
	for _, amount := range []int64{2183375100, 8348169966} {
		w, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved", Award: amount, Detail: raw(Detail{CharacterID: 123}), Keys: []string{}})
		if err != nil {
			t.Fatal(err)
		}
		input.Items = append(input.Items, SettlementInputItem{Source: "welfare", ID: w.ID})
	}
	health := eve.ContractSyncReady
	s.PaymentSync = func(_ context.Context, account string, id int64, since time.Time) (eve.ContractSyncHealth, error) {
		if account != userID || (id != 123 && id != main) || since.IsZero() {
			t.Fatal("invalid scope")
		}
		return health, nil
	}
	now := time.Now().UTC().Add(time.Minute)
	row := eve.DeliveryContract{ID: 9001, Type: "item_exchange", AssigneeID: 123, IssuerID: 456, Status: "outstanding", Issued: now, Price: "0", Reward: "105315450", ContentToken: "private-token", Payload: json.RawMessage(`{"hidden":true}`)}
	found := []eve.DeliveryContract{row}
	var strict []eve.DeliveryContract
	var lookupErr error
	var more bool
	var scans []int64
	s.PaymentContracts = func(_ context.Context, _ pgx.Tx, account string, recipient int64, ref string, _ time.Time) ([]eve.DeliveryContract, error) {
		if account != userID || ref == "" {
			t.Fatal("unscoped exact search")
		}
		if testSingleLossLookup(ref) {
			return nil, nil
		}
		if recipient == 123 {
			return strict, nil
		}
		return nil, nil
	}
	s.PaymentCandidates = func(_ context.Context, account string, recipient int64, since time.Time, amounts []int64) ([]eve.DeliveryContract, bool, error) {
		if account != userID || since.IsZero() || len(amounts) != 3 || !slices.Contains(amounts, int64(10531545066)) || !slices.Contains(amounts, int64(8348169966)) || !slices.Contains(amounts, int64(2183375100)) {
			t.Fatal("wrong amounts", amounts)
		}
		scans = append(scans, recipient)
		if recipient != 123 {
			return nil, false, nil
		}
		return found, more, lookupErr
	}
	view, err := s.CreateSettlementBatch(ctx, adminID, input)
	if err != nil || view.DuplicateCheck == nil || view.DuplicateCheck.State != "suspected" || len(view.DuplicateCheck.Candidates) != 1 || view.DuplicateCheck.Candidates[0].Match != "total" {
		t.Fatal(view.DuplicateCheck, err)
	}
	id := view.Batch.ID
	if _, err := s.SettlementBatch(ctx, userID, id); err == nil || len(scans) != 1 {
		t.Fatal("non-admin candidate scan")
	}
	if rows, err := s.SettlementBatches(ctx, adminID); err != nil || len(rows) != 1 || len(scans) != 1 {
		t.Fatal("list must not scan", err)
	}
	see := func(state string, n int) *SettlementDuplicateCheck {
		t.Helper()
		r, err := s.SettlementBatch(ctx, adminID, id)
		d := r.DuplicateCheck
		if err != nil || d == nil || d.State != state || len(d.Candidates) != n || d.Candidates == nil || r.Batch.ContractID != nil || r.Batch.CompletedCount != 0 || r.Batch.Version != view.Batch.Version {
			t.Fatalf("unexpected read %v %+v %+v", err, d, r.Batch)
		}
		b, _ := json.Marshal(d)
		if bytes.Contains(b, []byte("private-token")) || bytes.Contains(b, []byte("hidden")) {
			t.Fatal("exposed private content")
		}
		return d
	}
	numbered := row
	numbered.ID = 9002
	numbered.Status = "finished"
	numbered.AcceptorID = 123
	numbered.Title = "BATCH-typo"
	numbered.Reward = "83481700"
	wrongDirection := row
	wrongDirection.Price = "105315450"
	wrongDirection.Reward = "0"
	wrongOwner := row
	wrongOwner.AssigneeID = 333
	dead := row
	dead.Status = "cancelled"
	early := row
	early.Issued = now.Add(-time.Hour)
	found = []eve.DeliveryContract{wrongDirection, dead, wrongOwner, early, numbered, numbered}
	got := see("suspected", 1)
	if got.Candidates[0].Match != "partial" || got.Candidates[0].ContractID != 9002 {
		t.Fatal(got)
	}
	found = nil
	see("clear", 0)
	health = eve.ContractSyncPending
	see("incomplete", 0)
	health = eve.ContractSyncReady
	lookupErr = errors.New("stale cache")
	see("incomplete", 0)
	lookupErr = nil
	main = 789
	scans = nil
	found = []eve.DeliveryContract{row}
	see("suspected", 1)
	if !slices.Equal(scans, []int64{789, 123}) {
		t.Fatal(scans)
	}
	owners[123] = adminID
	scans = nil
	see("incomplete", 0)
	if !slices.Equal(scans, []int64{789}) {
		t.Fatal("accessed former recipient after transfer", scans)
	}
	owners[123] = userID
	main = 123
	for i := int64(0); i < 6; i++ {
		extra := row
		extra.ID = 9010 + i
		found = append(found, extra)
	}
	exact := row
	exact.ID = 888
	exact.Title = view.Batch.SettlementReference
	exact.Reward = "2"
	strict = []eve.DeliveryContract{exact}
	got = see("incomplete", 5)
	if !got.Truncated || got.Candidates[0].Match != "reference" || got.Candidates[0].ContractID != 888 {
		t.Fatal("exact contract hidden", got)
	}
	strict = nil
	found = nil
	more = true
	replay, err := s.CreateSettlementBatch(ctx, adminID, input)
	if err != nil || replay.Batch.ID != id || replay.DuplicateCheck == nil || !replay.DuplicateCheck.Truncated || replay.DuplicateCheck.State != "incomplete" {
		t.Fatal("replay", err)
	}
	var n int
	if err := s.Pool.QueryRow(ctx, "SELECT count(*) FROM eve_delivery_claims").Scan(&n); err != nil || n != 0 {
		t.Fatal("claim side-effect", err, n)
	}

	w, err := store.Read(ctx, s.Pool, input.Items[1].ID)
	if err != nil {
		t.Fatal(err)
	}
	w.State = "executing"
	w.Detail = raw(Detail{CharacterID: 123, PaymentStatus: "awaiting_acceptance", Delivery: &Delivery{Contract: row}})
	if _, err := store.Save(ctx, s.Pool, w); err != nil {
		t.Fatal(err)
	}
	see("source_conflict", 0)
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if err := s.CompleteMergedDeliveryTx(ctx, tx, w.ID, exact, adminID); !errors.Is(err, ErrConflict) {
		t.Fatal("replaced receipt", err)
	}
}

func TestSettlementDuplicatePreventsMergingSingleReceipt(t *testing.T) {
	ctx := context.Background()
	s, _ := fixture(t)
	s.MainCharacterID = func(context.Context, string) (int64, error) { return 123, nil }
	d := Detail{CharacterID: 123, PaymentStatus: "awaiting_acceptance", Delivery: &Delivery{Contract: eve.DeliveryContract{ID: 987}}}
	w, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "executing", Award: 10000, Detail: raw(d), Keys: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.CreateSettlementBatch(ctx, adminID, SettlementInput{RequestKey: key(19885), Items: []SettlementInputItem{{Source: "welfare", ID: w.ID}}})
	if !errors.Is(err, ErrConflict) {
		t.Fatal("expected original receipt to prevent merging", err)
	}
	rows, err := s.SettlementBatches(ctx, adminID)
	if err != nil || len(rows) > 0 {
		t.Fatal("partial creation", err)
	}
}

// A late individual receipt on the second case must also roll back the first
// case, its audit entry, the merged contract ID and the delivery claim.
func TestSettlementDuplicateAtomicRollback(t *testing.T) {
	ctx := context.Background()
	s, coins := fixture(t)
	s.MainCharacterID = func(context.Context, string) (int64, error) { return 123, nil }
	s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
		return map[int64]string{123: userID, 456: adminID}, nil
	}
	s.ClaimDelivery = eve.ClaimDeliveryTx
	s.ExchangeSettlementCompleteTx = coins.CompleteMergedDeliveryTx
	var attempted []int64
	s.SettlementCompleteTx = func(ctx context.Context, tx pgx.Tx, id int64, c eve.DeliveryContract, actor string) error {
		attempted = append(attempted, id)
		return s.CompleteMergedDeliveryTx(ctx, tx, id, c, actor)
	}
	input := SettlementInput{RequestKey: key(19886)}
	for _, amount := range []int64{10000, 20000} {
		w, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved", Award: amount, Detail: raw(Detail{CharacterID: 123}), Keys: []string{}})
		if err != nil {
			t.Fatal(err)
		}
		input.Items = append(input.Items, SettlementInputItem{Source: "welfare", ID: w.ID})
	}
	view, err := s.CreateSettlementBatch(ctx, adminID, input)
	if err != nil {
		t.Fatal(err)
	}
	first, second := input.Items[0].ID, input.Items[1].ID
	w, err := store.Read(ctx, s.Pool, second)
	if err != nil {
		t.Fatal(err)
	}
	w.State = "executing"
	w.Detail = raw(Detail{CharacterID: 123, PaymentStatus: "awaiting_acceptance", Delivery: &Delivery{Contract: eve.DeliveryContract{ID: 777}}})
	if _, err = store.Save(ctx, s.Pool, w); err != nil {
		t.Fatal(err)
	}
	s.PaymentContracts = func(_ context.Context, _ pgx.Tx, _ string, _ int64, ref string, _ time.Time) ([]eve.DeliveryContract, error) {
		if testSingleLossLookup(ref) {
			return nil, nil
		}
		return []eve.DeliveryContract{{ID: 888, Type: "item_exchange", Status: "finished", Title: view.Batch.SettlementReference,
			AssigneeID: 123, AcceptorID: 123, IssuerID: 456, Price: "0", Reward: "300", ItemsReady: true,
			Issued: view.Batch.CreatedAt, Completed: view.Batch.CreatedAt.Add(time.Second).Format(time.RFC3339Nano), ContentToken: "verified"}}, nil
	}
	if err = s.ProcessSettlementBatch(ctx, view.Batch.ID); !errors.Is(err, ErrConflict) || !slices.Equal(attempted, []int64{first, second}) {
		t.Fatal("expected conflict on the second source", attempted, err)
	}
	var claims, audits, done int
	err = s.Pool.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM eve_delivery_claims WHERE contract_id=888),
		(SELECT count(*) FROM welfare_audit WHERE case_id=$1 AND action='delivery_check'),
		(SELECT count(*) FROM welfare_contract_settlement_items WHERE batch_id=$2 AND state='completed')`, first, view.Batch.ID).Scan(&claims, &audits, &done)
	if err != nil || claims+audits+done != 0 {
		t.Fatal("partial settlement", claims, audits, done, err)
	}
	a, err := store.Read(ctx, s.Pool, first)
	if err != nil || a.State != "approved" {
		t.Fatal("first case changed", err)
	}
	z, err := store.Read(ctx, s.Pool, second)
	var detail Detail
	if err != nil || json.Unmarshal(z.Detail, &detail) != nil || detail.Delivery == nil || detail.Delivery.Contract.ID != 777 {
		t.Fatal("original receipt lost", err)
	}
	b, err := store.SettlementBatchByID(ctx, s.Pool, view.Batch.ID)
	if err != nil || b.ContractID != nil || b.CompletedCount != 0 {
		t.Fatal("batch changed", err)
	}
}

func TestSettlementDuplicateItemEvidence(t *testing.T) {
	b := store.SettlementBatch{Items: raw([]SettlementItemSummary{{TypeID: 42, Quantity: 3}})}
	c := eve.DeliveryContract{ItemsReady: true, Items: []eve.DeliveryItem{{TypeID: 42, Quantity: 2, Included: true}, {TypeID: 42, Quantity: 1, Included: true}}}
	incomplete := false
	if candidateMatch(b, nil, c, &incomplete) != "items" || incomplete {
		t.Fatal("missing matching item bundle")
	}
	c.Items[0].Included = false
	if candidateMatch(b, nil, c, &incomplete) != "" {
		t.Fatal("requested item")
	}
	c.ItemsReady = false
	if candidateMatch(b, nil, c, &incomplete) != "" || !incomplete {
		t.Fatal("unavailable items")
	}
	if !candidateAmount(10531545066, "105315451") || candidateAmount(10531545066, "105315450.65") || candidateAmount(0, "0") {
		t.Fatal("rounding")
	}
}

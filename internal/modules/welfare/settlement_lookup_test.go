package welfare

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func TestSettlementLookupHistoryAndScope(t *testing.T) {
	ctx := t.Context()
	s, _ := fixture(t)
	makeBatch := func(n int, items ...store.SettlementSelection) store.SettlementBatch {
		t.Helper()
		b, err := store.CreateSettlementBatch(ctx, s.Pool, adminID, key(n), "", userID, fmt.Sprintf("BATCH-20261227-%06d", n), 100, raw([]string{}), raw([]string{"123"}), items)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	run := func(sql string, args ...any) {
		t.Helper()
		if _, err := s.Pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	wf := store.SettlementSelection{Source: "welfare", SourceID: 77}
	ex := store.SettlementSelection{Source: "exchange", SourceID: 77}
	other := store.SettlementSelection{Source: "exchange", SourceID: 88}
	original := makeBatch(5501, wf, other)
	alias := "BATCH-20261013-4D12658A-3998-4E78-B853-7E31D991529A"
	run(`INSERT INTO welfare_contract_settlement_reference_repairs(batch_id,previous_reference,replacement_reference,operator_label,reason) VALUES($1,$2,$3,'test','lookup')`, original.ID, alias, original.SettlementReference)
	run(`UPDATE welfare_contract_settlement_items SET state='completed',last_error=$2 WHERE batch_id=$1`, original.ID, store.SettlementAwaitingAcceptanceError)
	run(`UPDATE welfare_contract_settlement_batches SET state='completed',completed_count=total_count WHERE id=$1`, original.ID)
	// Bury the original outside the default list. A second source uses the
	// same numeric ID, and the other cross-product key must not be selected.
	for n := 5600; n < 5700; n++ {
		makeBatch(n, store.SettlementSelection{Source: "welfare", SourceID: int64(n)})
	}
	fail := makeBatch(5801, ex)
	run(`UPDATE welfare_contract_settlement_items SET state='failed',attempts=3 WHERE batch_id=$1`, fail.ID)
	run(`UPDATE welfare_contract_settlement_batches SET state='failed',failed_count=1 WHERE id=$1`, fail.ID)
	if ok, err := s.MergedExchangeSettlement(ctx, nil, 77); err != nil || ok {
		t.Fatalf("released attempt blocked: %v %v", ok, err)
	}
	current := makeBatch(5802, ex)
	makeBatch(5803, store.SettlementSelection{Source: "welfare", SourceID: 88})
	legacy := makeBatch(5804, store.SettlementSelection{Source: "exchange", SourceID: 89})
	run(`UPDATE welfare_contract_settlement_batches SET settlement_reference=NULL WHERE id=$1`, legacy.ID)
	actor := adminID
	h := Handler{Service: s, User: func(*http.Request) string { return actor }}
	read := func(q string, code int) []SettlementBatchSummary {
		t.Helper()
		w := httptest.NewRecorder()
		h.settlementList(w, httptest.NewRequest("GET", "/settlements?"+q, nil))
		if w.Code != code {
			t.Fatalf("lookup %s expected %d got %d: %s", q, code, w.Code, w.Body.String())
		}
		if code != 200 {
			return nil
		}
		var p struct {
			Data struct {
				Items    []SettlementBatchSummary
				Resolved bool
			}
		}
		if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil || p.Data.Items == nil || p.Data.Resolved != (q != "") || strings.Contains(w.Body.String(), "duplicate_check") {
			t.Fatalf("invalid list for %s: %v", q, err)
		}
		return p.Data.Items
	}
	recent := read("", 200)
	if len(recent) != 100 || recent[99].ID <= original.ID {
		t.Fatal("default list changed")
	}
	for _, q := range []string{"source=welfare%3A77", "source=welfare:77&source=exchange:88&source=welfare:77", "reference=" + original.SettlementReference, "reference=" + alias} {
		rows := read(q, 200)
		if len(rows) != 1 || rows[0].ID != original.ID || len(rows[0].Entries) != 2 || rows[0].DeliveryStatus != "" {
			t.Fatalf("history lookup %s: %+v", q, rows)
		}
	}
	if rows := read("source=exchange:77", 200); len(rows) != 1 || rows[0].ID != current.ID {
		t.Fatal("wrong source or attempt", rows)
	}
	if rows := read("source=exchange:89&source=welfare:12345", 200); len(rows) != 0 {
		t.Fatal("matched legacy or unrelated item")
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if ok, err := s.MergedExchangeSettlement(ctx, tx, 77); err != nil || !ok {
		t.Fatal(ok, err)
	}
	for _, q := range []string{"source=welfare:0", "source=loan:1", "source=welfare:5&ref=x", "source=welfare:5&reference=" + alias, "reference=BAT", "reference=" + alias + "&reference=" + alias, "source=exchange:01", "source=welfare:9223372036854775808", "source=exchange:1%ZZ", strings.Repeat("source=exchange:77&", 101)} {
		read(q, 400)
	}
	actor = userID
	read("source=welfare:77", 404)
	read("reference="+alias, 404)
}

func TestSettlementPreventsOwnBatchAndPartialCancellation(t *testing.T) {
	ctx := t.Context()
	s, _ := fixture(t)
	d := Detail{CharacterID: 123}
	row, err := store.Save(ctx, s.Pool, Case{AccountID: adminID, CorporationID: 10, Kind: "solo", State: "approved", Award: 500, Detail: raw(d), Keys: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.CreateSettlementBatch(ctx, adminID, SettlementInput{RequestKey: key(6501), Items: []SettlementInputItem{{Source: "welfare", ID: row.ID}}})
	if !errors.Is(err, pgx.ErrNoRows) {
		t.Fatal("own batch allowed", err)
	}
	d.Cancellation = &Cancellation{Reason: "cancel"}
	c, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "cancel_requested", Award: 500, Detail: raw(d), Keys: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.CreateSettlementBatch(ctx, s.Pool, adminID, key(6502), "", userID, "BATCH-20261227-000002", 500, raw([]string{}), raw([]string{"123"}), []store.SettlementSelection{{Source: "welfare", SourceID: c.ID}})
	if err != nil {
		t.Fatal(err)
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	err = s.cancelLoss(ctx, tx, adminID, &c, &d, Command{Action: "approve_cancel", ConfirmedNotDelivered: true})
	if !errors.Is(err, ErrCancellationPayment) || c.State != "cancel_requested" {
		t.Fatal("partial cancellation allowed", c.State, err)
	}
	if err = s.cancelLoss(ctx, tx, adminID, &c, &d, Command{Action: "reject_cancel"}); err != nil || c.State != "approved" {
		t.Fatal(c.State, err)
	}
}

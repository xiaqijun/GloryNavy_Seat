package welfare

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func TestMemberBatchRecipient(t *testing.T) {
	s, _ := fixture(t)
	ctx := t.Context()
	row, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved", Detail: raw(Detail{}), Keys: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	// The recipient can change before the first contract is verified. Source IDs
	// are local to their module, so both links below deliberately have the same ID.
	b, err := store.CreateSettlementBatch(ctx, s.Pool, adminID, key(28801), "private", userID,
		"BATCH-20261228-000801", 100, raw([]int{}), raw([]int64{123}), []store.SettlementSelection{
			{Source: "welfare", SourceID: row.ID}, {Source: "exchange", SourceID: row.ID},
		})
	if err != nil {
		t.Fatal(err)
	}
	contract, recipient := int64(9901), int64(789)
	owner := userID
	var lookupErr error
	s.PaymentBindings = func(_ context.Context, tx pgx.Tx, ids []int64) (map[int64]string, error) {
		if tx != nil || len(ids) != 1 || ids[0] != recipient {
			t.Fatalf("unexpected member binding lookup: tx=%t ids=%v", tx != nil, ids)
		}
		if owner == "" {
			return nil, nil
		}
		return map[int64]string{recipient: owner}, lookupErr
	}
	actor := userID
	h := Handler{Service: s, User: func(*http.Request) string { return actor }}
	read := func(query string) []map[string]string {
		t.Helper()
		w := httptest.NewRecorder()
		h.requests(w, httptest.NewRequest("GET", "/requests"+query, nil))
		var payload struct {
			Data struct{ Batches []map[string]string }
		}
		if err := json.Unmarshal(w.Body.Bytes(), &payload); err != nil || w.Code != http.StatusOK {
			t.Fatalf("member requests: HTTP %d, %v", w.Code, err)
		}
		return payload.Data.Batches
	}
	check := func(status, reason, id string) {
		t.Helper()
		for _, q := range []string{"", "?summary=1"} {
			got := read(q)
			if len(got) != 2 || got[0]["source"] == got[1]["source"] {
				t.Fatalf("%s expected mixed batch: %v", q, got)
			}
			for _, link := range got {
				_, hasID := link["contract_recipient_id"]
				if link["reference"] != b.SettlementReference || link["id"] != strconv.FormatInt(row.ID, 10) ||
					link["status"] != status || link["contract_check"] != reason ||
					link["contract_recipient_id"] != id || hasID != (id != "") {
					t.Errorf("%s want status=%q reason=%q recipient=%q, got %v", q, status, reason, id, link)
				}
				for field := range link {
					switch field {
					case "reference", "source", "id", "status", "contract_check", "contract_recipient_id":
					default:
						t.Errorf("private field exposed: %q", field)
					}
				}
			}
		}
	}
	progress := func(detail string, cid, rid *int64) {
		t.Helper()
		if err := store.RecordSettlementProgress(ctx, s.Pool, b.ID, cid, rid, detail); err != nil {
			t.Fatal(err)
		}
	}
	check("waiting_contract", "", "")
	if _, err = s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_batches SET started_at=now() WHERE id=$1", b.ID); err != nil {
		t.Fatal(err)
	}
	check("", "", "")
	progress(store.SettlementNotFound, nil, nil)
	check("waiting_contract", "not_found", "")
	progress(store.SettlementMultipleError, nil, nil)
	check("multiple_contracts", "", "")
	progress(store.SettlementAwaitingAcceptanceError, &contract, nil)
	check("awaiting_acceptance", "", "")
	progress(settlementStatusHold, nil, &recipient)
	check("", "", "")
	for _, tc := range []struct{ detail, status, id string }{
		{store.SettlementAwaitingAcceptanceError, "awaiting_acceptance", "789"},
		{store.SettlementMultipleError, "multiple_contracts", "789"},
		{settlementIssuerHold, "contract_failed", "789"},
		{settlementStatusHold, "contract_failed", "789"},
		{"unknown", "contract_failed", ""},
		{store.SettlementMismatchError, "contract_mismatch", ""},
		{store.SettlementRejectedError, "contract_rejected", ""},
		{store.SettlementDeletedError, "contract_deleted", ""},
		{store.SettlementCancelledError, "contract_cancelled", ""},
		{store.SettlementFailedError, "contract_failed", ""},
	} {
		progress(tc.detail, &contract, &recipient)
		check(tc.status, "", tc.id)
	}
	if _, err = s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_items SET last_error=$2 WHERE batch_id=$1 AND source='exchange'", b.ID, store.SettlementAwaitingAcceptanceError); err != nil {
		t.Fatal(err)
	}
	check("contract_failed", "", "")
	progress(store.SettlementAwaitingAcceptanceError, &contract, &recipient)
	actor = adminID
	if got := read(""); len(got) != 0 {
		t.Fatalf("another account's batch shown to admin: %v", got)
	}
	actor = userID
	for _, current := range []string{"", otherID} {
		owner = current
		check("awaiting_acceptance", "", "")
	}
	owner, lookupErr = userID, errors.New("binding unavailable")
	check("awaiting_acceptance", "", "")
	lookupErr = nil
	if _, err = s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_items SET state='completed' WHERE batch_id=$1", b.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = store.RefreshSettlementBatch(ctx, s.Pool, b.ID); err != nil {
		t.Fatal(err)
	}
	check("", "", "789")
	owner = otherID
	check("", "", "")
	owner = userID
	if _, err = s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_batches SET recipient_ids='[123,789]' WHERE id=$1", b.ID); err != nil {
		t.Fatal(err)
	}
	check("", "", "")
}

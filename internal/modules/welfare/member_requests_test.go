package welfare

import (
	"context"
	"encoding/json"
	"errors"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

func TestMemberRequestReadAndSelfDecisions(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	save := func(owner, kind string) Case {
		v, err := store.Save(ctx, s.Pool, Case{AccountID: owner, CorporationID: 10, Kind: kind, State: "submitted", Detail: raw(Detail{Description: "Original", CharacterName: "Pilot"}), Keys: []string{}})
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	save(userID, "solo")
	own := save(adminID, "solo")
	if err := store.Audit(ctx, s.Pool, adminID, key(9210), "fp", "apply", "", own.ID, own); err != nil {
		t.Fatal(err)
	}
	for n, action := range []string{"information", "reject", "external"} {
		_, err := s.Execute(ctx, adminID, Command{ID: own.ID, Version: own.Version, RequestKey: key(9211 + n), Action: action, Note: "test"})
		if !errors.Is(err, ErrConflict) {
			t.Fatalf("self decision %s: %v", action, err)
		}
	}
	for n := 0; n < 50; n++ {
		save(adminID, "solo")
	}
	own.State = "approved"
	own, err := store.Save(ctx, s.Pool, own)
	if err != nil {
		t.Fatal(err)
	}
	batch, err := store.CreateSettlementBatch(ctx, s.Pool, adminID, key(9290), "internal note", adminID, "BATCH-20261225-000089", 100, raw([]string{}), raw([]string{"123"}), []store.SettlementSelection{{Source: "welfare", SourceID: own.ID}, {Source: "exchange", SourceID: own.ID}})
	if err != nil {
		t.Fatal(err)
	}
	if err = store.RescheduleSettlementBatch(ctx, s.Pool, batch.ID, store.SettlementAwaitingAcceptanceError); err != nil {
		t.Fatal(err)
	}
	h := Handler{Service: s, User: func(*http.Request) string { return adminID }}
	read := func(cursor string) string {
		w := httptest.NewRecorder()
		h.requests(w, httptest.NewRequest("GET", "/requests?before="+cursor, nil))
		if w.Code != 200 || strings.Contains(w.Body.String(), userID) || strings.Contains(w.Body.String(), "internal note") {
			t.Fatalf("unexpected response %d", w.Code)
		}
		var payload struct {
			Data struct {
				Items   []Case              `json:"items"`
				Events  []store.MemberEvent `json:"history"`
				Batches []store.MemberBatch `json:"batches"`
				Next    string              `json:"next_cursor"`
			} `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &payload); err != nil {
			t.Fatal(err)
		}
		p := payload.Data
		if cursor == "" {
			if len(p.Items) != 50 || len(p.Batches) != 2 || p.Batches[0].Status != "awaiting_acceptance" || p.Next != strconv.FormatInt(p.Items[49].ID, 10) {
				t.Fatalf("first page: %d, %s, %+v", len(p.Items), p.Next, p.Batches)
			}
		} else if len(p.Items) != 1 || p.Items[0].ID != own.ID || len(p.Events) != 1 || p.Events[0].Note != "Original" || !p.Events[0].Mine || p.Next != "" || len(p.Batches) != 0 {
			t.Fatalf("unexpected second page: %+v", p)
		}
		return p.Next
	}
	read(read(""))
	if v, err := store.Read(ctx, s.Pool, own.ID); err != nil || v.Version != own.Version || v.State != own.State {
		t.Fatalf("read changed case %v", err)
	}
}

func TestMemberRequestDeliveryTimeline(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	v, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved", Detail: raw(Detail{}), Keys: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	// The timestamp and version change on every poll, even when the status does not.
	poll := func(n int, state, status, contract, gameStatus string) {
		t.Helper()
		_, e := s.Pool.Exec(ctx, `INSERT INTO welfare_audit(actor_id,request_key,fingerprint,case_id,action,note,result)
            SELECT $1::uuid,gen_random_uuid(),'delivery-check',$2,'delivery_check',seq::text,
              jsonb_build_object('version',seq,'state',$3::text,'detail',jsonb_build_object('payment_status',$4::text,
              'delivery',jsonb_build_object('contract',jsonb_build_object('id',$5::text,'status',$6::text,'checked_at',clock_timestamp()))))
            FROM generate_series(1,$7::int) seq`, adminID, v.ID, state, status, contract, gameStatus, n)
		if e != nil {
			t.Fatal(e)
		}
	}
	poll(1024, "approved", "waiting_contract", "", "")
	poll(2, "approved", "awaiting_acceptance", "10", "outstanding")
	poll(2, "approved", "awaiting_acceptance", "11", "outstanding")
	poll(2, "approved", "awaiting_acceptance", "11", "finished")
	poll(2, "approved", "waiting_contract", "", "")
	for _, n := range []int{9321, 9322} {
		if err = store.Audit(ctx, s.Pool, adminID, key(n), "human", "information", "same reminder", v.ID, v); err != nil {
			t.Fatal(err)
		}
	}
	poll(2, "approved", "waiting_contract", "", "")
	poll(2, "completed", "complete", "12", "finished")
	events, err := store.MemberEvents(ctx, s.Pool, userID, []int64{v.ID})
	if err != nil || len(events) != 9 || events[0].State != "completed" || events[0].PaymentStatus != "complete" || events[1].PaymentStatus != "waiting_contract" || events[2].Action != "information" || events[3].Action != "information" {
		t.Fatalf("unexpected timeline length %d: %v", len(events), err)
	}
	for _, e := range events {
		if e.Action == "delivery_check" && e.Note != "1" {
			t.Fatal("not the first observation in a run")
		}
	}
	var count int
	if err = s.Pool.QueryRow(ctx, "SELECT count(*) FROM welfare_audit WHERE case_id=$1", v.ID).Scan(&count); err != nil || count != 1038 {
		t.Fatalf("source audit count %d: %v", count, err)
	}
}

func TestMemberRequestCurrentBatch(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	makeBatch := func(n int, ref string) store.SettlementBatch {
		t.Helper()
		v, err := store.CreateSettlementBatch(ctx, s.Pool, adminID, key(n), "", userID, ref, 100, raw([]string{}), raw([]string{"123"}), []store.SettlementSelection{{Source: "exchange", SourceID: 88}})
		if err != nil {
			t.Fatal(err)
		}
		if err = store.RescheduleSettlementBatch(ctx, s.Pool, v.ID, store.SettlementAwaitingAcceptanceError); err != nil {
			t.Fatal(err)
		}
		return v
	}
	old := makeBatch(9323, "BATCH-20261225-000090")
	if _, err := s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_items SET state='failed',attempts=3 WHERE batch_id=$1", old.ID); err != nil {
		t.Fatal(err)
	}
	if b, err := store.MemberBatches(ctx, s.Pool, userID); err != nil || len(b) != 0 {
		t.Fatalf("expired batch visible: %+v %v", b, err)
	}
	current := makeBatch(9324, "BATCH-20261225-000091")
	if b, err := store.MemberBatches(ctx, s.Pool, userID); err != nil || len(b) != 1 || b[0].Reference != current.SettlementReference || b[0].Status != store.SettlementAwaitingAcceptance {
		t.Fatalf("wrong current batch: %+v %v", b, err)
	}
	if _, err := s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_items SET state='completed' WHERE batch_id=$1", current.ID); err != nil {
		t.Fatal(err)
	}
	if b, err := store.MemberBatches(ctx, s.Pool, userID); err != nil || len(b) != 1 || b[0].Reference != current.SettlementReference || b[0].Status != "" {
		t.Fatalf("completed batch still awaiting acceptance: %+v %v", b, err)
	}
	if b, err := store.MemberBatches(ctx, s.Pool, adminID); err != nil || len(b) != 0 {
		t.Fatalf("admin saw another account's links: %+v %v", b, err)
	}
}

func TestMemberRequestCursorValidation(t *testing.T) {
	h := Handler{User: func(*http.Request) string { return userID }}
	for _, q := range []string{"before=-1", "before=0", "before=01", "before=%2B1", "before=123&before=1", "before=%zz", "account=other"} {
		w := httptest.NewRecorder()
		h.requests(w, httptest.NewRequest("GET", "/requests?"+q, nil))
		if w.Code != http.StatusBadRequest {
			t.Fatalf("invalid cursor %q: status %d", q, w.Code)
		}
	}
}

func TestMemberRequestSummaryOptions(t *testing.T) {
	for _, q := range []string{"summary=", "summary=0", "summary=true", "summary=01", "summary=1&summary=1", "summary=1&account=me", "summary=1&before=01", "before=3&before=2&summary=1"} {
		if _, _, err := memberRequestOptions(q); err != ErrInvalid {
			t.Fatalf("accepted malformed query %q", q)
		}
	}
	for _, q := range []string{"summary=1&before=2", "before=2&summary=1"} {
		if before, summary, err := memberRequestOptions(q); before != 2 || !summary || err != nil {
			t.Fatalf("rejected %q: %v", q, err)
		}
	}
}

func TestMemberRequestSummaryWithdrawal(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	save := func(owner string) Case {
		v, err := store.Save(ctx, s.Pool, Case{AccountID: owner, CorporationID: 10, Kind: "solo", State: "cancelled", Detail: raw(Detail{}), Keys: []string{}})
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	own, reviewed, foreign := save(userID), save(userID), save(otherID)
	for n, event := range []struct {
		v             Case
		actor, action string
	}{
		{own, userID, "apply"},
		{own, adminID, "delivery_check"},
		{own, userID, "cancel"},
		{reviewed, adminID, "approve_cancel"},
		{foreign, otherID, "cancel"},
	} {
		if err := store.Audit(ctx, s.Pool, event.actor, key(9550+n), "summary", event.action, "note", event.v.ID, event.v); err != nil {
			t.Fatal(err)
		}
	}
	h := Handler{Service: s, User: func(*http.Request) string { return userID }}
	read := func(q string, count, events int) []store.MemberEvent {
		t.Helper()
		w := httptest.NewRecorder()
		h.requests(w, httptest.NewRequest("GET", "/requests?"+q, nil))
		var response struct {
			Data struct {
				Items   []Case              `json:"items"`
				History []store.MemberEvent `json:"history"`
			} `json:"data"`
		}
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &response) != nil || response.Data.History == nil || len(response.Data.Items) != count || len(response.Data.History) != events {
			t.Fatalf("unexpected response for %s: HTTP %d, %d items, %d events", q, w.Code, len(response.Data.Items), len(response.Data.History))
		}
		return response.Data.History
	}
	read("", 2, 4)
	for _, q := range []string{"summary=1", "summary=1&before=" + strconv.FormatInt(reviewed.ID, 10)} {
		count := 2
		if strings.Contains(q, "before=") {
			count = 1
		}
		rows := read(q, count, 1)
		if rows[0].ID != own.ID || !rows[0].Mine || rows[0].Action != "cancel" || rows[0].State != "" || rows[0].PaymentStatus != "" {
			t.Fatalf("unexpected summary: %+v", rows)
		}
	}
	read("summary=1&before="+strconv.FormatInt(own.ID, 10), 0, 0)
}

func TestMemberRequestLargeSnapshots(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	v, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved", Detail: raw(Detail{}), Keys: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	// Large nested evidence pushes the snapshot out of line. Only the small
	// projection and genuine changes should reach the handler.
	_, err = s.Pool.Exec(ctx, `WITH payload AS (
        SELECT repeat(string_agg(md5(i::text),''),25) AS evidence FROM generate_series(1,105) i
    )
    INSERT INTO welfare_audit(actor_id,request_key,fingerprint,case_id,action,note,result)
    SELECT $1::uuid,gen_random_uuid(),'delivery-check',$2,'delivery_check',seq::text,
        jsonb_build_object('version',seq,'state','approved','detail',
            jsonb_build_object('payment_status','awaiting_acceptance','evidence',evidence,
                'delivery',jsonb_build_object('contract',jsonb_build_object('status','outstanding',
                    'id',CASE WHEN seq<=64 THEN '11' ELSE '12' END,'checked_at',clock_timestamp()))))
    FROM generate_series(1,128) AS poll(seq) CROSS JOIN payload ORDER BY poll.seq`, adminID, v.ID)
	if err != nil {
		t.Fatal(err)
	}
	ids := []int64{v.ID}
	events, err := store.MemberEvents(ctx, s.Pool, userID, ids)
	if err != nil || len(events) != 2 || events[0].Note != "65" || events[1].Note != "1" ||
		events[0].PaymentStatus != "awaiting_acceptance" || events[1].State != "approved" {
		t.Fatalf("large snapshot timeline: %d events, err=%v", len(events), err)
	}
	if rows, err := store.MemberCancellations(ctx, s.Pool, userID, ids); err != nil || len(rows) != 0 {
		t.Fatalf("unexpected summary: %+v err=%v", rows, err)
	}
}

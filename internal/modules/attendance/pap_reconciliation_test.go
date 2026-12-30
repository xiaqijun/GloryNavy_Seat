package attendance

import (
	"context"
	"errors"
	"testing"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/exchange"
)

func TestPAPCorrectionsConsumePendingBeforeConverted(t *testing.T) {
	ctx := t.Context()
	s, coins, e := conversionFixture(t)
	if err := coins.EditSource(ctx, manager, exchange.SourceEdit{ID: "pap", Mode: "manual", MinorPerUnit: 250, Version: 1, RequestKey: "81111111-1111-4111-8111-111111111101"}); err != nil {
		t.Fatal(err)
	}
	set := func(points int32, key string) {
		t.Helper()
		if err := s.SetPAP(ctx, manager, e.ID, PAPChange{Version: e.Version, RequestKey: key, Points: points, Reason: "活动积分"}); err != nil {
			t.Fatal(err)
		}
		e.Version++
	}
	set(2, "81111111-1111-4111-8111-111111111102")
	q, err := s.ConvertPAP(ctx, manager, e.ID, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.ConvertPAP(ctx, manager, e.ID, &PAPConversion{Version: e.Version, RequestKey: "81111111-1111-4111-8111-111111111103", Token: q.Token, Reason: "统一兑换"}); err != nil {
		t.Fatal(err)
	}
	coinTotal(t, s, 1500) // Three characters at two PAP each.
	set(4, "81111111-1111-4111-8111-111111111104")
	set(3, "81111111-1111-4111-8111-111111111105")
	coinTotal(t, s, 1500)
	q, err = s.ConvertPAP(ctx, manager, e.ID, nil)
	if err != nil || q.Converted != 6 || q.Pending != 3 || q.CoinsMinor != 750 {
		t.Fatal("manual correction", q, err)
	}
	if err = coins.EditSource(ctx, manager, exchange.SourceEdit{ID: "pap", Mode: "automatic", MinorPerUnit: 1000, Version: 2, RequestKey: "81111111-1111-4111-8111-111111111106"}); err != nil {
		t.Fatal(err)
	}
	set(2, "81111111-1111-4111-8111-111111111107")
	coinTotal(t, s, 1500)
	set(3, "81111111-1111-4111-8111-111111111108")
	coinTotal(t, s, 2250) // Only the increase, at the original rate.
	set(1, "81111111-1111-4111-8111-111111111109")
	coinTotal(t, s, 750)
}

func TestPAPSupplementPreservesAwardsAfterRosterEdits(t *testing.T) {
	ctx := t.Context()
	s, coins, e := conversionFixture(t)
	if err := coins.EditSource(ctx, manager, exchange.SourceEdit{ID: "pap", Mode: "automatic", MinorPerUnit: 100, Version: 1, RequestKey: "81111111-1111-4111-8111-111111111201"}); err != nil {
		t.Fatal(err)
	}
	mark := func(id int64, present bool, key string) {
		t.Helper()
		change, err := s.Change(ctx, manager, e.ID, "manual", Change{Version: e.Version, CharacterID: id, Present: present, RequestKey: key, Reason: "修订名单"})
		if err != nil {
			t.Fatal(err)
		}
		e = change.Event
	}
	mark(4, false, "81111111-1111-4111-8111-111111111202")
	if err := s.SetPAP(ctx, manager, e.ID, PAPChange{Version: e.Version, RequestKey: "81111111-1111-4111-8111-111111111203", Points: 2, Reason: "发分"}); err != nil {
		t.Fatal(err)
	}
	e.Version++
	coinTotal(t, s, 400)
	mark(2, false, "81111111-1111-4111-8111-111111111204")
	c := PAPChange{Version: e.Version, RequestKey: "81111111-1111-4111-8111-111111111205", Points: 2, Supplement: true, Reason: "补发"}
	if err := s.SetPAP(ctx, manager, e.ID, c); !errors.Is(err, ErrConflict) {
		t.Fatal("empty supplement debited a prior award", err)
	}
	coinTotal(t, s, 400)
	mark(4, true, "81111111-1111-4111-8111-111111111206")
	c.Version, c.RequestKey = e.Version, "81111111-1111-4111-8111-111111111207"
	for range 2 {
		if err := s.SetPAP(ctx, manager, e.ID, c); err != nil {
			t.Fatal("supplement or replay", err)
		}
	}
	coinTotal(t, s, 600)
	history, err := s.PAPHistory(ctx, manager, e.ID, 0)
	if err != nil || len(history.Items) != 3 || history.Items[2].CharacterID != 4 || history.Items[2].Delta != 2 {
		t.Fatal("unexpected supplement ledger", history, err)
	}
	var delta int64
	if err = s.Pool.QueryRow(ctx, `SELECT (payload->>'pap_delta')::bigint FROM attendance_audit WHERE event_id=$1 AND request_key=$2`, e.ID, c.RequestKey).Scan(&delta); err != nil || delta != 2 {
		t.Fatal("unexpected supplement audit", delta, err)
	}
}

func TestFleetPAPReissueAfterRevokeAndReopen(t *testing.T) {
	ctx := t.Context()
	s, coins, e := conversionFixture(t)
	if err := coins.EditSource(ctx, manager, exchange.SourceEdit{ID: "pap", Mode: "automatic", MinorPerUnit: 100, Version: 1, RequestKey: "81111111-1111-4111-8111-111111111301"}); err != nil {
		t.Fatal(err)
	}
	c := PAPChange{Version: e.Version, RequestKey: "81111111-1111-4111-8111-111111111302", Points: 2, Reason: "发分"}
	if err := s.SetPAP(ctx, manager, e.ID, c); err != nil {
		t.Fatal(err)
	}
	coinTotal(t, s, 600)
	c.Version, c.RequestKey, c.Revoke = c.Version+1, "81111111-1111-4111-8111-111111111303", true
	if err := s.SetPAP(ctx, manager, e.ID, c); err != nil {
		t.Fatal(err)
	}
	coinTotal(t, s, 0)
	opened, err := s.Change(ctx, manager, e.ID, "reopen", Change{Version: c.Version + 1, RequestKey: "81111111-1111-4111-8111-111111111304", Reason: "重新点名"})
	if err != nil {
		t.Fatal(err)
	}
	// Character 4 has temporarily moved to another account.
	bindings := s.Bindings
	s.Bindings = func(ctx context.Context, tx pgx.Tx, ids []int64) ([]Binding, error) {
		rows, err := bindings(ctx, tx, ids)
		for i := range rows {
			if rows[i].ID == 4 {
				rows[i].UserID = manager
			}
		}
		return rows, err
	}
	capture := Change{Version: opened.Event.Version, RequestKey: "81111111-1111-4111-8111-111111111305", SourceID: 1, PAPPoints: 3}
	first, err := s.Change(ctx, manager, e.ID, "capture_pap", capture)
	if err != nil || first.PAPAwarded != 2 || !first.Event.PAPIssued {
		t.Fatal("reissue", first, err)
	}
	coinTotal(t, s, 600)
	if _, err = s.Change(ctx, manager, e.ID, "capture_pap", capture); err != nil {
		t.Fatal("replay", err)
	}
	capture.Version, capture.RequestKey = first.Event.Version, "81111111-1111-4111-8111-111111111306"
	repeat, err := s.Change(ctx, manager, e.ID, "capture_pap", capture)
	if err != nil || repeat.PAPAwarded != 0 {
		t.Fatal("repeat capture", repeat, err)
	}
	coinTotal(t, s, 600)
	s.Bindings = bindings
	capture.Version, capture.RequestKey = repeat.Event.Version, "81111111-1111-4111-8111-111111111307"
	late, err := s.Change(ctx, manager, e.ID, "capture_pap", capture)
	if err != nil || late.PAPAwarded != 1 {
		t.Fatal("original owner restored", late, err)
	}
	coinTotal(t, s, 900)
	history, err := s.PAPHistory(ctx, member, e.ID, 0)
	if err != nil || len(history.Items) != 3 || history.Items[0].Delta != 2 || history.Items[1].Delta != -2 || history.Items[2].Delta != 3 {
		t.Fatal("incorrect owner or ledger", history, err)
	}
}

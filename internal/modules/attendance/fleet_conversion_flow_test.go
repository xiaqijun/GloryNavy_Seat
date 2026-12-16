package attendance

import (
	"errors"
	"testing"
	"time"

	"glorynavy.local/seat/internal/modules/exchange"
)

func TestFleetManualPAPConversionLifecycle(t *testing.T) {
	ctx := t.Context()
	s, coins, _ := conversionFixture(t)
	if err := coins.EditSource(ctx, manager, exchange.SourceEdit{ID: "pap", Mode: "manual", MinorPerUnit: 1000, Version: 1, RequestKey: "71111111-1111-4111-8111-111111111201"}); err != nil {
		t.Fatal(err)
	}
	e, err := s.Create(ctx, manager, Create{CorporationID: 10, Title: "Patrol", StartsAt: time.Now().Add(-time.Hour), RequestKey: "71111111-1111-4111-8111-111111111202"})
	if err != nil {
		t.Fatal(err)
	}
	fleet := s.EVE.(*fakeEVE)
	members := fleet.fleet.Members
	// The pilot joining later is the only additional eligible character.
	fleet.fleet.Members = members[:3]
	c := Change{Version: e.Version, SourceID: 1, PAPPoints: 1, RequestKey: "71111111-1111-4111-8111-111111111203"}
	first, err := s.Change(ctx, manager, e.ID, "capture_pap", c)
	if err != nil || first.PAPAwarded != 2 {
		t.Fatal("first capture", first, err)
	}
	if _, err = s.ConvertPAP(ctx, manager, e.ID, nil); !errors.Is(err, ErrConflict) {
		t.Fatal("open event conversion", err)
	}
	fleet.fleet.Members = members
	c.Version, c.RequestKey = first.Event.Version, "71111111-1111-4111-8111-111111111204"
	second, err := s.Change(ctx, manager, e.ID, "capture_pap", c)
	if err != nil || second.PAPAwarded != 1 {
		t.Fatal("supplement", second, err)
	}
	closed, err := s.Change(ctx, manager, e.ID, "close", Change{Version: second.Event.Version, RequestKey: "71111111-1111-4111-8111-111111111205"})
	if err != nil {
		t.Fatal(err)
	}
	coinTotal(t, s, 0)
	q, err := s.ConvertPAP(ctx, manager, e.ID, nil)
	if err != nil || q.Pending != 3 || q.Characters != 3 || q.CoinsMinor != 3000 || q.Converted != 0 {
		t.Fatal("quote", q, err)
	}
	conversion := PAPConversion{Version: closed.Event.Version, RequestKey: "71111111-1111-4111-8111-111111111206", Token: q.Token, Reason: "Patrol"}
	for range 2 {
		if _, err = s.ConvertPAP(ctx, manager, e.ID, &conversion); err != nil {
			t.Fatal("conversion or retry", err)
		}
		coinTotal(t, s, 3000)
	}
	q, err = s.ConvertPAP(ctx, manager, e.ID, nil)
	if err != nil || q.Pending != 0 || q.Converted != 3 || q.CoinsMinor != 0 {
		t.Fatal("post-conversion quote", q, err)
	}
}

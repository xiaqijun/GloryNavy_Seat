package welfare

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func TestSettlementUnboundRecipientUsesVerifiedIssuerContract(t *testing.T) {
	s, coins := fixture(t)
	ctx := t.Context()
	s.ClaimDelivery = eve.ClaimDeliveryTx
	s.SettlementCompleteTx = s.CompleteMergedDeliveryTx
	s.ExchangeSettlementCompleteTx = coins.CompleteMergedDeliveryTx
	bound := true
	s.MainCharacterID = func(context.Context, string) (int64, error) {
		if bound {
			return 123, nil
		}
		return 0, nil
	}
	s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
		owners := map[int64]string{456: adminID}
		if bound {
			owners[123] = userID
		}
		return owners, nil
	}
	s.Characters = func(_ context.Context, account string) ([]Character, error) {
		if account == adminID {
			return []Character{{ID: 456, AccountID: adminID, CorporationID: 10}}, nil
		}
		if bound && account == userID {
			return []Character{{ID: 123, AccountID: userID, CorporationID: 10}}, nil
		}
		return nil, nil
	}
	input := SettlementInput{RequestKey: key(803)}
	var cases []Case
	for _, amount := range []int64{10099, 20099} {
		row, err := store.Save(ctx, s.Pool, Case{
			AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved", Award: amount,
			Detail: raw(Detail{CharacterID: 123, PaymentStatus: "waiting_contract"}), Keys: []string{},
		})
		if err != nil {
			t.Fatal(err)
		}
		cases = append(cases, row)
		input.Items = append(input.Items, SettlementInputItem{Source: "welfare", ID: row.ID})
	}
	view, err := s.CreateSettlementBatch(ctx, adminID, input)
	if err != nil {
		t.Fatal(err)
	}
	b := view.Batch
	// Give the ESI timestamps whole-second precision without sleeping between scans.
	issued := time.Now().UTC().Truncate(time.Second).Add(-2 * time.Minute)
	if _, err = s.Pool.Exec(ctx, `UPDATE welfare_contract_settlement_batches SET created_at=$2 WHERE id=$1`, b.ID, issued.Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
	contract := eve.DeliveryContract{
		ID: 903, OwnerKind: "character", OwnerID: 123, Type: "item_exchange", Title: b.SettlementReference,
		IssuerID: 456, IssuerCorporationID: 10, AssigneeID: 123, Price: "0", Reward: "301", ItemsReady: true,
		Status: "outstanding", Issued: issued, ContentToken: "original-terms",
	}
	s.PaymentContracts = func(_ context.Context, _ pgx.Tx, account string, owner int64, ref string, since time.Time) ([]eve.DeliveryContract, error) {
		if testSingleLossLookup(ref) {
			if bound || account != adminID || owner != 456 {
				t.Fatal("unbound payment must only use verified issuer evidence")
			}
			return nil, nil
		}
		if ref != b.SettlementReference || since.After(contract.Issued) {
			t.Fatalf("unexpected contract filter %q %s", ref, since)
		}
		if account == userID && owner == 123 && !bound {
			return nil, pgx.ErrNoRows
		}
		if !(bound && account == userID && owner == 123 || !bound && account == adminID && owner == 456) {
			t.Fatalf("unexpected contract scope %s/%d", account, owner)
		}
		return []eve.DeliveryContract{contract}, nil
	}
	process := func() error {
		t.Helper()
		if _, err := s.Pool.Exec(ctx, `UPDATE welfare_contract_settlement_batches SET next_run_at=now() WHERE id=$1`, b.ID); err != nil {
			t.Fatal(err)
		}
		return s.ProcessSettlementBatch(ctx, b.ID)
	}
	assertPending := func() {
		t.Helper()
		got, err := s.SettlementBatch(ctx, adminID, b.ID)
		if err != nil || got.Batch.DeliveryStatus != store.SettlementAwaitingAcceptance || got.Batch.CompletedCount != 0 ||
			got.Batch.ContractID == nil || *got.Batch.ContractID != contract.ID || got.Batch.ContractRecipientID == nil || *got.Batch.ContractRecipientID != 123 {
			t.Fatalf("missing original pending contract: %+v %v", got.Batch, err)
		}
		var claims int
		if err := s.Pool.QueryRow(ctx, `SELECT count(*) FROM eve_delivery_claims WHERE contract_id=$1`, contract.ID).Scan(&claims); err != nil || claims != 0 {
			t.Fatalf("premature claim: %d %v", claims, err)
		}
		for _, before := range cases {
			row, err := store.Read(ctx, s.Pool, before.ID)
			if err != nil || row.State != "approved" || row.Version != before.Version {
				t.Fatalf("premature settlement: %+v %v", row, err)
			}
		}
	}
	if err := process(); err != nil {
		t.Fatal(err)
	}
	assertPending()

	// The original recipient has left. Only the issuer can still see the finished contract.
	bound = false
	contract.OwnerID = 456
	contract.Status = "finished"
	contract.Completed = issued.Add(time.Minute).Format(time.RFC3339)
	contract.AcceptorID = 999
	if err := process(); !errors.Is(err, ErrConflict) {
		t.Fatalf("mismatched acceptor: %v", err)
	}
	assertPending()

	contract.AcceptorID = 123
	if err := process(); err != nil {
		t.Fatal(err)
	}
	if err := s.ProcessSettlementBatch(ctx, b.ID); err != nil {
		t.Fatal(err)
	}
	got, err := s.SettlementBatch(ctx, adminID, b.ID)
	if err != nil || got.Batch.State != "completed" || got.Batch.CompletedCount != 2 || len(got.Items) != 2 {
		t.Fatalf("batch not completed: %+v %v", got, err)
	}
	var claims int
	if err := s.Pool.QueryRow(ctx, `SELECT count(*) FROM eve_delivery_claims WHERE contract_id=$1 AND module='welfare' AND reference_id=$2`, contract.ID, b.ID).Scan(&claims); err != nil || claims != 1 {
		t.Fatalf("batch claims: %d %v", claims, err)
	}
	for _, before := range cases {
		row, err := store.Read(ctx, s.Pool, before.ID)
		if err != nil || row.State != "completed" || row.Version != before.Version+1 {
			t.Fatalf("expected exactly one completion: %+v %v", row, err)
		}
		var d Detail
		if err := json.Unmarshal(row.Detail, &d); err != nil || d.PaymentStatus != "finished" || d.Delivery == nil ||
			d.Delivery.ConfirmedBy != adminID || d.Delivery.Contract.ID != contract.ID || d.Delivery.Contract.AcceptorID != 123 {
			t.Fatalf("missing verified receipt for %d: %+v %v", row.ID, d, err)
		}
		var total, matching int
		err = s.Pool.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE actor_id=$2 AND result->>'state'='completed'
			AND (result->>'version')::bigint=$3 AND result #>> '{detail,payment_status}'='finished')
			FROM welfare_audit WHERE case_id=$1 AND action='delivery_check'`, row.ID, adminID, row.Version).Scan(&total, &matching)
		if err != nil || total != 1 || matching != 1 {
			t.Fatalf("case %d delivery audits: %d matching of %d %v", row.ID, matching, total, err)
		}
	}
}

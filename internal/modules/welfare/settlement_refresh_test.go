package welfare

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/exchange"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func mixedRefreshFixture(t *testing.T) (*Service, *exchange.Service, SettlementInput) {
	t.Helper()
	ctx := t.Context()
	s, coins := fixture(t)
	coins.Administrator, coins.LockAccounts, coins.Contracts, coins.Names = s.Administrator, s.LockAccounts, s.PaymentContracts, rewardNames{}
	coins.Bindings = func(context.Context, pgx.Tx, []int64) ([]exchange.Binding, error) {
		return []exchange.Binding{{ID: 123, Name: "Pilot", UserID: userID}}, nil
	}
	grant := Command{Action: "grant", RequestKey: key(41201), CorporationID: 10, Note: "贡献奖励", Lines: []GrantLine{{userID, 1234}}}
	q, err := s.Preview(ctx, adminID, grant)
	if err != nil {
		t.Fatal(err)
	}
	grant.Token = q.Token
	if _, err := s.Execute(ctx, adminID, grant); err != nil {
		t.Fatal(err)
	}
	if err := coins.EditShop(ctx, adminID, "rate", exchange.ShopEdit{Version: 1, RequestKey: key(41202), Rate: 10000}); err != nil {
		t.Fatal(err)
	}
	if err := coins.EditShop(ctx, adminID, "reward", exchange.ShopEdit{RequestKey: key(41203), TypeID: 34, Quantity: 10, Value: 401, Stock: 2, Enabled: true}); err != nil {
		t.Fatal(err)
	}
	shop, err := coins.Shop(ctx, adminID, 0)
	if err != nil || len(shop.Rewards) != 1 {
		t.Fatal("create reward", err)
	}
	order, err := coins.ClaimReward(ctx, userID, exchange.ClaimReward{RewardID: shop.Rewards[0].ID, RewardVersion: shop.Rewards[0].Version, RateVersion: shop.Version, RecipientID: 123, RequestKey: key(41204)})
	if err != nil {
		t.Fatal(err)
	}
	row, err := store.Save(ctx, s.Pool, Case{AccountID: userID, CorporationID: 10, Kind: "solo", State: "approved",
		Award: 10000, Detail: raw(Detail{CharacterID: 123}), Keys: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	s.MainCharacterID = func(context.Context, string) (int64, error) { return 123, nil }
	s.PaymentBindings = func(context.Context, pgx.Tx, []int64) (map[int64]string, error) {
		return map[int64]string{123: userID, 456: adminID}, nil
	}
	s.ClaimDelivery = eve.ClaimDeliveryTx
	s.SettlementCompleteTx = s.CompleteMergedDeliveryTx
	s.ExchangeSettlementCompleteTx = coins.CompleteMergedDeliveryTx
	s.ExchangeSettlementStartTx = coins.StartSettlementTx
	s.ExchangeDelivery, s.ExchangeSettlementEligible, s.ExchangeSettlementAccount = coins.CheckDelivery, coins.SettlementEligible, coins.SettlementAccount
	s.ExchangeSettlementReward = func(ctx context.Context, id int64) (SettlementReward, error) {
		r, recipient, account, _, err := coins.SettlementReward(ctx, id)
		if err != nil {
			return SettlementReward{}, err
		}
		out := SettlementReward{AccountID: account, RecipientID: recipient, ISKMinor: r.ISKMinor}
		for _, item := range r.Items {
			out.Items = append(out.Items, SettlementItemSummary{TypeID: item.ID, Quantity: item.Quantity, Name: item.Name})
		}
		return out, nil
	}
	return s, coins, SettlementInput{RequestKey: key(41205), Items: []SettlementInputItem{{Source: "welfare", ID: row.ID}, {Source: "exchange", ID: order}}}
}

func TestSettlementRefreshAfterMixedCreation(t *testing.T) {
	ctx := t.Context()
	s, coins, input := mixedRefreshFixture(t)
	order := input.Items[1]
	assertStarted := func(started bool) {
		t.Helper()
		item, err := coins.ApprovalOrderSnapshot(ctx, order.ID)
		var snapshot exchange.RewardOrder
		if err != nil || json.Unmarshal(item.Payload, &snapshot) != nil || snapshot.Delivery.Started != started {
			t.Fatalf("started=%v, want %v: %v", snapshot.Delivery.Started, started, err)
		}
	}
	calls := 0
	s.AfterSettlementChange = func(ctx context.Context, changed []SettlementInputItem) {
		calls++
		if len(changed) != 1 || changed[0] != order {
			t.Fatal("only the exchange receipt changed", changed)
		}
		if _, err := store.SettlementBatchByRequestKey(ctx, s.Pool, adminID, input.RequestKey); err != nil {
			t.Fatal("batch not committed", err)
		}
		assertStarted(true)
	}
	failed := errors.New("stop after starting exchange")
	s.ExchangeSettlementStartTx = func(ctx context.Context, tx pgx.Tx, actor, account string, id int64) error {
		if err := coins.StartSettlementTx(ctx, tx, actor, account, id); err != nil {
			return err
		}
		return failed
	}
	if _, err := s.CreateSettlementBatch(ctx, adminID, input); !errors.Is(err, failed) || calls != 0 {
		t.Fatal("failed batch creation", calls, err)
	}
	assertStarted(false)
	s.ExchangeSettlementStartTx = coins.StartSettlementTx
	for range 2 {
		if _, err := s.CreateSettlementBatch(ctx, adminID, input); err != nil || calls != 1 {
			t.Fatal("creation should refresh once", calls, err)
		}
	}
}

func TestSettlementRefreshAfterMixedCompletion(t *testing.T) {
	ctx := t.Context()
	s, coins, input := mixedRefreshFixture(t)
	view, err := s.CreateSettlementBatch(ctx, adminID, input)
	if err != nil {
		t.Fatal(err)
	}
	b := view.Batch
	c := eve.DeliveryContract{ID: 41206, Type: "item_exchange", Title: b.SettlementReference, Status: "finished",
		IssuerID: 456, AssigneeID: 123, AcceptorID: 123, Price: "0", Reward: "100", ItemsReady: true,
		Items:  []eve.DeliveryItem{{TypeID: 34, Quantity: 10, Included: true}},
		Issued: b.CreatedAt, Completed: b.CreatedAt.Add(time.Second).Format(time.RFC3339Nano), ContentToken: "verified"}
	s.PaymentContracts = func(_ context.Context, _ pgx.Tx, _ string, _ int64, ref string, _ time.Time) ([]eve.DeliveryContract, error) {
		if ref == c.Title {
			return []eve.DeliveryContract{c}, nil
		}
		return nil, nil
	}
	assertState := func(completed bool) {
		t.Helper()
		batch, err := store.SettlementBatchByID(ctx, s.Pool, b.ID)
		if err != nil || (batch.State == "completed") != completed || (batch.ContractID != nil) != completed {
			t.Fatal("unexpected batch state", batch.State, err)
		}
		row, err := s.ApprovalCaseSnapshot(ctx, input.Items[0].ID)
		if err != nil || (row.State == "completed") != completed {
			t.Fatal("unexpected welfare state", row.State, err)
		}
		order, err := coins.ApprovalOrderSnapshot(ctx, input.Items[1].ID)
		if err != nil || (order.State == "fulfilled") != completed {
			t.Fatal("unexpected exchange state", order.State, err)
		}
	}
	calls := 0
	s.AfterSettlementChange = func(_ context.Context, changed []SettlementInputItem) {
		calls++
		if len(changed) != 2 || !slices.Contains(changed, input.Items[0]) || !slices.Contains(changed, input.Items[1]) {
			t.Fatal("incorrect completion refresh", changed)
		}
		assertState(true)
	}
	// Fail after the source write to exercise rollback of all prior work.
	failed := errors.New("stop after completing exchange")
	s.ExchangeSettlementCompleteTx = func(ctx context.Context, tx pgx.Tx, id int64, contract eve.DeliveryContract, actor string) error {
		if err := coins.CompleteMergedDeliveryTx(ctx, tx, id, contract, actor); err != nil {
			return err
		}
		return failed
	}
	if err := s.ProcessSettlementBatch(ctx, b.ID); !errors.Is(err, failed) || calls != 0 {
		t.Fatal("failed batch completion", calls, err)
	}
	assertState(false)
	s.ExchangeSettlementCompleteTx = coins.CompleteMergedDeliveryTx
	if _, err := s.Pool.Exec(ctx, "UPDATE welfare_contract_settlement_batches SET next_run_at=now() WHERE id=$1", b.ID); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := s.ProcessSettlementBatch(ctx, b.ID); err != nil || calls != 1 {
			t.Fatal("completion should refresh once", calls, err)
		}
	}
}

package sentry

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

type monitorRewardFundingFake struct {
	calls []struct {
		account string
		amount  int64
	}
}

func (f *monitorRewardFundingFake) CreditMonitorRewardTx(_ context.Context, _ pgx.Tx, account, _ string, _ string, amount int64) error {
	f.calls = append(f.calls, struct {
		account string
		amount  int64
	}{account: account, amount: amount})
	return nil
}

func TestMonitorRewardsBatchWalletCreditResolvesRemoteKey(t *testing.T) {
	f := newPricingFixture(t)
	ctx := context.Background()
	pricing, err := f.service.EditTimePricing(ctx, f.admin, TimePricingEdit{
		AlertHourlyPriceMinor:    100,
		MonitorHourlyRewardMinor: 1800,
		Version:                  0,
	})
	if err != nil {
		t.Fatal(err)
	}
	if pricing.UpdatedAt == nil {
		t.Fatal("missing reward price effective time")
	}
	// Use one complete billing hour after the policy takes effect.
	start := pricing.UpdatedAt.UTC().Truncate(time.Hour).Add(time.Hour)
	middle := start.Add(2 * time.Second).Format(time.RFC3339)
	localKey := "11111111-1111-4111-8111-111111111111"
	remoteKey := "22222222-2222-4222-8222-222222222222"
	operation := "33333333-3333-4333-8333-333333333333"
	if _, err := f.pool.Exec(ctx, `INSERT INTO sentry_keys(id,account_id,operation_id,remote_key_id,name,key_prefix,key_hash,permissions,status) VALUES($1,$2,$3,$4,'monitor','eve_',decode(repeat('00',32),'hex'),ARRAY['monitor'],'active')`, localKey, f.member, operation, remoteKey); err != nil {
		t.Fatal(err)
	}
	funding := &monitorRewardFundingFake{}
	f.service.MonitorRewardFunding = funding
	contributions := []MonitorContribution{
		{ContributionID: "contribution-1", AccountID: f.member, KeyID: remoteKey, ClientID: "client-1", SystemName: "Jita", PrimaryGeneration: 1, StartedAt: start.Format(time.RFC3339), EndedAt: middle, DurationSeconds: 2, Eligibility: "eligible"},
		{ContributionID: "contribution-2", AccountID: f.member, KeyID: remoteKey, ClientID: "client-1", SystemName: "Jita", PrimaryGeneration: 1, StartedAt: middle, EndedAt: start.Add(4 * time.Second).Format(time.RFC3339), DurationSeconds: 2, Eligibility: "eligible"},
	}
	if err := f.service.settleMonitorContributions(ctx, contributions, "", "cursor-2"); err != nil {
		t.Fatal(err)
	}
	if len(funding.calls) != 1 || funding.calls[0].account != f.member || funding.calls[0].amount != 2 {
		t.Fatalf("funding calls = %#v, want one aggregated 2-minor credit", funding.calls)
	}
	var rewarded int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM sentry_monitor_rewards WHERE account_id=$1 AND state='rewarded'`, f.member).Scan(&rewarded); err != nil {
		t.Fatal(err)
	}
	if rewarded != 2 {
		t.Fatalf("rewarded rows = %d, want 2 evidence rows", rewarded)
	}
	page, err := f.service.ReadMonitorRewards(ctx, f.member, 50)
	if err != nil {
		t.Fatal(err)
	}
	if page.TotalCount != 2 || page.TotalMinor != 2 || len(page.Items) != 1 || page.Items[0].CoinsMinor != 2 {
		t.Fatalf("reward page totals = count %d, minor %d, items %#v; want 2, 2, one merged item", page.TotalCount, page.TotalMinor, page.Items)
	}
	_ = localKey
}

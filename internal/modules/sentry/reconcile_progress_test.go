package sentry

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/riverqueue/river"
	"glorynavy.local/seat/internal/testutil"
)

type balanceGate struct {
	roundingWorkerSettlement
	blocked, blockedUsage string
}

func (g *balanceGate) SettleClientUsage(ctx context.Context, c ClientUsageSettlement) error {
	if c.AccountID == g.blocked || c.UsageID == g.blockedUsage {
		return ErrUsageBalancePending
	}
	return g.roundingWorkerSettlement.SettleClientUsage(ctx, c)
}

func TestClientUsageWorkerIsolatesShortBalanceAcrossPages(t *testing.T) {
	ctx, pool := t.Context(), testutil.Database(t)
	const blocked = "11111111-1111-4111-8111-111111111111"
	const available = "22222222-2222-4222-8222-22222222222a"
	if _, err := pool.Exec(ctx, "INSERT INTO identity_users(id) VALUES($1),($2)", blocked, available); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO sentry_alert_pricing(id,price_version,unit_seconds,unit_price_minor,max_grant_seconds,grant_ttl_seconds,updated_by,charging_enabled) VALUES(1,'v1',3600,200,7200,3600,$1,true)`, available); err != nil {
		t.Fatal(err)
	}
	usage := func(id, account string, second int) ClientUsage {
		start := time.Date(2026, 10, 24, 0, 0, second, 0, time.UTC)
		return ClientUsage{UsageID: id, AccountID: account, KeyID: "key", ClientID: "client", SystemID: "30000142", DurationSeconds: 1,
			StartedAt: start.Format(time.RFC3339), EndedAt: start.Add(time.Second).Format(time.RFC3339)}
	}
	remote := &roundingWorkerRemote{pages: map[string]ClientUsagePage{
		"":  {Usage: []ClientUsage{usage("unpaid", blocked, 0), usage("first", available, 1)}, NextCursor: "a", HasMore: true},
		"a": {Usage: []ClientUsage{usage("second", available, 2)}, NextCursor: "b", HasMore: true},
		"b": {Usage: []ClientUsage{usage("third", available, 3)}, NextCursor: "c"},
	}}
	gate := &balanceGate{blocked: blocked}
	gate.received = map[string]ClientUsageSettlement{}
	s := &Service{Pool: pool, AlertEnabled: true, ClientUsageRemote: remote, AlertFunding: gate, AlertSettlement: gate}
	w := &clientUsageWorker{runtime: s}
	run := func(wantCursor string, wantCount int) {
		t.Helper()
		var snooze *river.JobSnoozeError
		if err := w.Work(ctx, nil); !errors.As(err, &snooze) {
			t.Fatal(err)
		}
		if current, err := s.clientUsageCursor(ctx); err != nil || current != wantCursor || len(gate.received) != wantCount {
			t.Fatalf("cursor=%q ids=%d err=%v", current, len(gate.received), err)
		}
	}
	run("", 2)
	run("", 3)
	w = &clientUsageWorker{runtime: s}
	run("", 3)
	gate.blocked = ""
	run("a", 4)
	run("b", 4)
	run("c", 4)

	// A second account runs out on a lookahead page. A cheaper later
	// interval for that account must not jump ahead on the next run.
	gate.blocked, gate.blockedUsage = blocked, "large"
	remote.pages["c"] = ClientUsagePage{Usage: []ClientUsage{usage("pending", blocked, 4)}, NextCursor: "d", HasMore: true}
	remote.pages["d"] = ClientUsagePage{Usage: []ClientUsage{usage("large", available, 5)}, NextCursor: "e", HasMore: true}
	remote.pages["e"] = ClientUsagePage{Usage: []ClientUsage{usage("small", strings.ToUpper(available), 6)}, NextCursor: "f"}
	run("c", 4)
	run("c", 4)
	gate.blockedUsage = ""
	run("c", 5)
	if _, ok := gate.received["large"]; !ok {
		t.Fatal("earlier charge was not retried on a new scan")
	}
	run("c", 6)
	gate.blocked = ""
	run("d", 7)
	run("e", 7)
	run("f", 7)
}

type monitorFeedFixture struct{ page MonitorContributionPage }

func (r *monitorFeedFixture) ListMonitorContributions(context.Context, string, int) (MonitorContributionPage, error) {
	return r.page, nil
}

func TestMonitorWorkerReconcilesPrePricingHistoryAndPaidIntervals(t *testing.T) {
	f := newPricingFixture(t)
	ctx := t.Context()
	const remoteKey = "22222222-2222-4222-8222-222222222222"
	if _, err := f.pool.Exec(ctx, `INSERT INTO sentry_keys(id,account_id,operation_id,remote_key_id,name,key_prefix,key_hash,permissions,status)
		VALUES(gen_random_uuid(),$1,gen_random_uuid(),$2,'monitor','eve_',decode(repeat('00',32),'hex'),ARRAY['monitor'],'active')`, f.member, remoteKey); err != nil {
		t.Fatal(err)
	}
	interval := func(id string, start time.Time) MonitorContribution {
		return MonitorContribution{ContributionID: id, AccountID: f.member, KeyID: remoteKey, ClientID: "client",
			SystemName: "Jita", PrimaryGeneration: 1, DurationSeconds: 2, Eligibility: "eligible",
			StartedAt: start.UTC().Format(time.RFC3339Nano), EndedAt: start.Add(2 * time.Second).UTC().Format(time.RFC3339Nano)}
	}
	remote := &monitorFeedFixture{MonitorContributionPage{NextCursor: "paid", Contributions: []MonitorContribution{interval("old", time.Now().Add(-time.Hour))}}}
	funding := &monitorRewardFundingFake{}
	f.service.MonitorRemote, f.service.MonitorRewardFunding = remote, funding
	w := &monitorRewardWorker{runtime: f.service}
	run := func(want string, credits int) {
		t.Helper()
		var snooze *river.JobSnoozeError
		if err := w.Work(ctx, nil); !errors.As(err, &snooze) {
			t.Fatal(err)
		}
		if cursor, err := f.service.monitorCursor(ctx); err != nil || cursor != want || len(funding.calls) != credits {
			t.Fatalf("cursor=%q credits=%d err=%v", cursor, len(funding.calls), err)
		}
	}
	run("", 0)
	price, err := f.service.EditTimePricing(ctx, f.admin, TimePricingEdit{AlertHourlyPriceMinor: 100, MonitorHourlyRewardMinor: 1800})
	if err != nil || price.UpdatedAt == nil {
		t.Fatal(err)
	}
	old := interval("old", price.UpdatedAt.Add(-2*time.Second))
	old.SystemID, old.SystemName = "30000142", "30002187|Jita"
	remote.page.Contributions = []MonitorContribution{old, interval("new", price.UpdatedAt.Add(time.Second))}
	run("paid", 1)
	remote.page.Contributions[0].AccountID = strings.ToUpper(old.AccountID)
	run("paid", 1)
	var reason string
	err = f.pool.QueryRow(ctx, `SELECT price_snapshot->>'reason' FROM sentry_monitor_rewards
		WHERE contribution_id='old' AND state='excluded' AND coins_minor=0`).Scan(&reason)
	if err != nil || reason != "before_first_price" || funding.calls[0].amount != 1 {
		t.Fatalf("reason=%q credit=%d error=%v", reason, funding.calls[0].amount, err)
	}
	reject := func(changed MonitorContribution) {
		t.Helper()
		remote.page = MonitorContributionPage{NextCursor: "drift", Contributions: []MonitorContribution{changed}}
		if err := w.Work(ctx, nil); !errors.Is(err, ErrConflict) {
			t.Fatalf("reused pre-pricing contribution ID must be rejected: %v", err)
		}
		if cursor, err := f.service.monitorCursor(ctx); err != nil || cursor != "paid" || len(funding.calls) != 1 {
			t.Fatalf("cursor=%q credits=%d err=%v", cursor, len(funding.calls), err)
		}
	}
	reject(interval("old", price.UpdatedAt.Add(10*time.Second)))
	moved := old
	moved.ClientID, moved.SystemID, moved.SystemName = "client|30000142", "30002187", "Jita"
	if monitorFingerprint(old) != monitorFingerprint(moved) {
		t.Fatal("fixture must exercise ambiguous legacy field boundaries")
	}
	reject(moved)

	// A temporary exclusion may be finalized only for the same interval.
	pending := old
	pending.ContributionID, pending.Eligibility = "pending", "ineligible"
	remote.page = MonitorContributionPage{NextCursor: "paid", Contributions: []MonitorContribution{pending}}
	run("paid", 1)
	moved.ContributionID = pending.ContributionID
	reject(moved)
	pending.Eligibility = "eligible"
	remote.page = MonitorContributionPage{NextCursor: "paid", Contributions: []MonitorContribution{pending}}
	run("paid", 1)
	reject(moved)
}

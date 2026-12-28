package welfare

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func mustReversionCase(t *testing.T, s *Service, actor string, command Command) Case {
	t.Helper()
	out, err := s.Execute(context.Background(), actor, command)
	if err != nil {
		t.Fatalf("%s: %v", command.Action, err)
	}
	var v Case
	if err = json.Unmarshal(out, &v); err != nil {
		t.Fatal(err)
	}
	return v
}

func cancelForReversion(t *testing.T, s *Service, v Case, n int) Command {
	t.Helper()
	s.PaymentContracts = func(context.Context, pgx.Tx, string, int64, string, time.Time) ([]eve.DeliveryContract, error) {
		return nil, nil
	}
	request := mustReversionCase(t, s, userID, Command{Action: "request_cancel", ID: v.ID, Version: v.Version, RequestKey: key(n), Note: "cancel"})
	cancelled := mustReversionCase(t, s, adminID, Command{Action: "approve_cancel", ID: v.ID, Version: request.Version, RequestKey: key(n + 1), Note: "approved", ConfirmedNotDelivered: true})
	return Command{Action: "revert_cancel_review", ID: v.ID, Version: cancelled.Version, RequestKey: key(n + 2), Note: "reopen", ConfirmedNotDelivered: true}
}

func limitedActivityApplication(t *testing.T, s *Service, withContract bool) Command {
	t.Helper()
	input := ActivityProjectInput{CorporationID: 10, RequestKey: key(33000), Name: "One claim", Enabled: true, CoinsMinor: 50, ClaimLimit: 1}
	if withContract {
		input.RewardID, input.RewardVersion = 7, 1
		s.LibraryReward = func(context.Context, string, int64, int64, int64) (*GrowthRewards, error) {
			return &GrowthRewards{ISKMinor: 10000, Items: []GrowthItem{{ID: 34, Quantity: 2, Name: "Tritanium"}}, Fittings: []GrowthFitting{}}, nil
		}
	}
	p, err := s.SaveActivityProject(context.Background(), adminID, input)
	if err != nil {
		t.Fatal(err)
	}
	png, err := base64.StdEncoding.DecodeString("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y3cpxsAAAAASUVORK5CYII=")
	if err != nil {
		t.Fatal(err)
	}
	return Command{Action: "apply", Kind: p.Kind, CorporationID: 10, RequestKey: activityChildRequestKey(key(33001), 123),
		Detail: Detail{CharacterID: 123, ActivityBatchKey: key(33001)}, Images: []ActivityImage{{MIME: "image/png", Content: png}}}
}

func TestActivityReversionCannotDuplicateCoinCredit(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	apply := limitedActivityApplication(t, s, false)
	a := mustReversionCase(t, s, userID, apply)
	rejected := mustReversionCase(t, s, adminID, Command{Action: "reject", ID: a.ID, Version: a.Version, RequestKey: key(33002), Note: "reject"})
	apply.RequestKey, apply.Detail.ActivityBatchKey = activityChildRequestKey(key(33003), 123), key(33003)
	b := mustReversionCase(t, s, userID, apply)
	mustReversionCase(t, s, adminID, Command{Action: "approve", ID: b.ID, Version: b.Version, RequestKey: key(33004), Note: "approve"})
	reopen := Command{Action: "revert_approval", ID: a.ID, Version: rejected.Version, RequestKey: key(33005), Note: "reopen"}
	if _, err := s.Execute(ctx, adminID, reopen); !errors.Is(err, ErrActivityClaimed) {
		t.Fatalf("reopening consumed slot: %v", err)
	}
	current, err := store.Read(ctx, s.Pool, a.ID)
	if err != nil || current.State != "rejected" || current.Version != rejected.Version {
		t.Fatalf("failed reversion changed case: %+v %v", current, err)
	}
	// An older deployment could already have reopened this case. Approval
	// must reject it independently, before issuing any coins.
	if _, err = s.Pool.Exec(ctx, `UPDATE welfare_cases SET state='submitted' WHERE id=$1`, a.ID); err != nil {
		t.Fatal(err)
	}
	approve := Command{Action: "approve", ID: a.ID, Version: rejected.Version, RequestKey: key(33006), Note: "approve"}
	if _, err = s.Execute(ctx, adminID, approve); !errors.Is(err, ErrActivityClaimed) {
		t.Fatalf("approval of duplicate claim: %v", err)
	}
	var total int64
	if err = s.Pool.QueryRow(ctx, `SELECT coalesce(sum(delta),0) FROM exchange_coin_ledger`).Scan(&total); err != nil || total != 50 {
		t.Fatalf("credited amount: %d %v", total, err)
	}
}

func TestActivityReversionRestoresKeylessCancellation(t *testing.T) {
	s, _ := fixture(t)
	apply := limitedActivityApplication(t, s, true)
	apply.Detail.ActivityBatchKey = "" // Legacy single-character application.
	a := mustReversionCase(t, s, userID, apply)
	approved := mustReversionCase(t, s, adminID, Command{Action: "approve", ID: a.ID, Version: a.Version, RequestKey: key(33102), Note: "approve"})
	reopen := cancelForReversion(t, s, approved, 33103)
	apply.RequestKey, apply.Detail.ActivityBatchKey = activityChildRequestKey(key(33106), 123), key(33106)
	b := mustReversionCase(t, s, userID, apply)
	if _, err := s.Execute(context.Background(), adminID, reopen); !errors.Is(err, ErrActivityClaimed) {
		t.Fatalf("reopening occupied claim: %v", err)
	}
	mustReversionCase(t, s, userID, Command{Action: "cancel", ID: b.ID, Version: b.Version, RequestKey: key(33107)})
	restored := mustReversionCase(t, s, adminID, reopen)
	if restored.State != "cancel_requested" || len(restored.Keys) != 0 {
		t.Fatalf("restored activity: %+v", restored)
	}
	apply.RequestKey, apply.Detail.ActivityBatchKey = activityChildRequestKey(key(33108), 123), key(33108)
	if _, err := s.Execute(context.Background(), userID, apply); !errors.Is(err, ErrActivityClaimed) {
		t.Fatalf("restored case must occupy slot: %v", err)
	}
}

func TestActivityReversionRacesNewClaim(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	apply := limitedActivityApplication(t, s, false)
	a := mustReversionCase(t, s, userID, apply)
	rejected := mustReversionCase(t, s, adminID, Command{Action: "reject", ID: a.ID, Version: a.Version, RequestKey: key(33202), Note: "reject"})
	apply.RequestKey, apply.Detail.ActivityBatchKey = activityChildRequestKey(key(33203), 123), key(33203)
	reopen := Command{Action: "revert_approval", ID: a.ID, Version: rejected.Version, RequestKey: key(33204), Note: "reopen"}
	start, results := make(chan struct{}), make(chan error, 2)
	run := func(actor string, command Command) {
		<-start
		_, err := s.Execute(ctx, actor, command)
		results <- err
	}
	go run(adminID, reopen)
	go run(userID, apply)
	close(start)
	first, second := <-results, <-results
	if first != nil {
		first, second = second, first
	}
	if first != nil || !errors.Is(second, ErrActivityClaimed) {
		t.Fatalf("race results: %v / %v", first, second)
	}
}

func TestLossCancellationReversionChecksOriginalMonth(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	month := int64(20_000)
	setQuota(t, s, Config{LossMonthlyCapMinor: &month})
	a := mustReversionCase(t, s, adminID, quotaApprove(quotaPending(t, s, 33301), 12_000, 33301))
	reopen := cancelForReversion(t, s, a, 33302)
	b := mustReversionCase(t, s, adminID, quotaApprove(quotaPending(t, s, 33305), 9_000, 33305))
	if _, err := s.Execute(ctx, adminID, reopen); !errors.Is(err, ErrLossMonthlyQuota) {
		t.Fatalf("reused monthly allowance: %v", err)
	}
	if claimed, err := store.Claimed(ctx, s.Pool, a.Keys[0]); err != nil || claimed {
		t.Fatalf("failed reversion reserved killmail: %v %v", claimed, err)
	}
	// Simulate a prior approval month, distinct from the reversion month.
	_, _, _, _, currentMonth, _ := lossQuotaPeriods(time.Now())
	previousMonth := currentMonth.AddDate(0, -1, 0)
	if _, err := s.Pool.Exec(ctx, `UPDATE welfare_audit SET created_at=$3 WHERE case_id IN ($1,$2) AND action='approve'`, a.ID, b.ID, previousMonth); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Execute(ctx, adminID, reopen); !errors.Is(err, ErrLossMonthlyQuota) {
		t.Fatalf("reversion ignored prior approval month: %v", err)
	}
	if _, err := s.Pool.Exec(ctx, `UPDATE welfare_audit SET created_at=$2 WHERE case_id=$1 AND action='approve'`, b.ID, currentMonth); err != nil {
		t.Fatal(err)
	}
	restored := mustReversionCase(t, s, adminID, reopen)
	if restored.State != "cancel_requested" || restored.Award != a.Award {
		t.Fatalf("restoration changed approval: %+v", restored)
	}
	mustReversionCase(t, s, adminID, Command{Action: "reject_cancel", ID: a.ID, Version: restored.Version, RequestKey: key(33306), Note: "continue delivery"})
	used, err := store.ApprovedLossTotal(ctx, s.Pool, userID, 10, a.Kind, previousMonth, currentMonth)
	if err != nil || used != a.Award {
		t.Fatalf("original month usage: %d %v", used, err)
	}
}

func TestLossCancellationReversionCountsPendingReservations(t *testing.T) {
	s, _ := fixture(t)
	ctx := context.Background()
	month := int64(20_000)
	setQuota(t, s, Config{LossMonthlyCapMinor: &month})
	a := mustReversionCase(t, s, adminID, quotaApprove(quotaPending(t, s, 33401), 12_000, 33401))
	reopen := cancelForReversion(t, s, a, 33402)
	pending := quotaPending(t, s, 33405)
	setPendingAmount := func(amount int64) {
		t.Helper()
		if _, err := s.Pool.Exec(ctx, `UPDATE welfare_cases SET detail=jsonb_set(detail,'{base_minor}',to_jsonb($2::bigint)) WHERE id=$1`, pending.ID, amount); err != nil {
			t.Fatal(err)
		}
	}
	setPendingAmount(8_001)
	if _, err := s.Execute(ctx, adminID, reopen); !errors.Is(err, ErrLossMonthlyQuota) {
		t.Fatalf("pending reservation: %v", err)
	}
	setPendingAmount(8_000)
	mustReversionCase(t, s, adminID, reopen)
}

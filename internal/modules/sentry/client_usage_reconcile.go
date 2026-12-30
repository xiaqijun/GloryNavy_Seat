package sentry

import (
	"context"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/riverqueue/river"
	platformjobs "glorynavy.local/seat/internal/platform/jobs"
)

// AlertIntervalSettlement is the narrow exchange boundary for one online
// time interval. There is no event, delivery or ACK reconciliation path.
type AlertIntervalSettlement interface {
	ReserveAlertInterval(context.Context, string, string, string, time.Time, time.Time) error
	SettleAlertInterval(context.Context, string, string, string) error
}

type clientUsageReconcileArgs struct{}

func (clientUsageReconcileArgs) Kind() string { return "sentry.client-usage-reconcile.v1" }

type clientUsageWorker struct {
	river.WorkerDefaults[clientUsageReconcileArgs]
	runtime *Service
	mu      sync.Mutex
	// Only the fully settled prefix is durable. A restart may repeat the
	// speculative scan, using the same idempotent raw usage IDs.
	blockedAt, scanAfter string
	// A later page must not spend the balance owed to an earlier interval.
	scanBlocked map[string]bool
}

var ErrUsageBalancePending = errors.New("client usage awaiting sufficient coins")

func clientUsageExtension(s *Service, enabled bool) platformjobs.Extension {
	return platformjobs.Extension{
		Register: func(workers *river.Workers) []*river.PeriodicJob {
			river.AddWorker(workers, &clientUsageWorker{runtime: s})
			if !enabled {
				return nil
			}
			return []*river.PeriodicJob{river.NewPeriodicJob(
				river.PeriodicInterval(time.Minute),
				func() (river.JobArgs, *river.InsertOpts) {
					return clientUsageReconcileArgs{}, &river.InsertOpts{Queue: "exchange", UniqueOpts: platformjobs.ActiveUnique(), MaxAttempts: 5}
				},
				&river.PeriodicJobOpts{RunOnStart: true},
			)}
		},
		Bind: func(_ *river.Client[pgx.Tx]) {},
	}
}

func (w *clientUsageWorker) Work(ctx context.Context, _ *river.Job[clientUsageReconcileArgs]) error {
	if !w.mu.TryLock() {
		return river.JobSnooze(time.Second)
	}
	defer w.mu.Unlock()
	s := w.runtime
	if s == nil || s.ClientUsageRemote == nil || s.AlertFunding == nil || s.AlertSettlement == nil || s.Pool == nil {
		return river.JobSnooze(time.Hour)
	}
	enabled, err := s.alertChargingEnabled(ctx)
	if err != nil {
		return err
	}
	if !enabled {
		return river.JobSnooze(time.Minute)
	}
	cursor, err := s.clientUsageCursor(ctx)
	if err != nil {
		return err
	}
	page, err := s.ClientUsageRemote.ListClientUsage(ctx, cursor, 100)
	if err != nil {
		return err
	}
	policy, err := s.currentAlertPolicy(ctx)
	if err != nil {
		return err
	}
	_, cumulative := s.AlertSettlement.(CumulativeAlertSettlement)
	deferred := make(map[string]bool)
	settle := func(rows []ClientUsage, blocked map[string]bool) error {
		if !cumulative {
			rows = mergeContinuousClientUsage(rows, policy.MaxGrantSeconds)
		}
		for _, usage := range rows {
			// Use the same UUID identity as the wallet, even across pages.
			account := strings.TrimSpace(usage.AccountID)
			var id pgtype.UUID
			if id.Scan(account) == nil && id.Valid {
				account = id.String()
			}
			if blocked[account] {
				continue
			}
			err := s.settleClientUsage(ctx, usage)
			if cumulative && errors.Is(err, ErrUsageBalancePending) {
				blocked[account] = true
				continue
			}
			if err != nil {
				return err
			}
		}
		return nil
	}
	if err := settle(page.Usage, deferred); err != nil {
		return err
	}
	if len(deferred) != 0 {
		// Revisit the unpaid page first on each run, then scan at most one
		// additional page. Never checkpoint past an outstanding charge.
		if !page.HasMore {
			w.scanAfter, w.scanBlocked = "", nil
			return river.JobSnooze(time.Minute)
		}
		if w.blockedAt != cursor || w.scanAfter == "" {
			w.blockedAt, w.scanAfter = cursor, nextUsageCursor(page)
			w.scanBlocked = deferred
		} else {
			for account := range deferred {
				w.scanBlocked[account] = true
			}
		}
		extra, err := s.ClientUsageRemote.ListClientUsage(ctx, w.scanAfter, 100)
		if err != nil {
			return err
		}
		if err := settle(extra.Usage, w.scanBlocked); err != nil {
			return err
		}
		if extra.HasMore && len(extra.Usage) > 0 && nextUsageCursor(extra) != w.scanAfter {
			w.scanAfter = nextUsageCursor(extra)
			return river.JobSnooze(time.Second)
		}
		w.scanAfter, w.scanBlocked = "", nil
		return river.JobSnooze(time.Minute)
	}
	w.scanAfter, w.scanBlocked = "", nil
	if len(page.Usage) > 0 {
		if err := s.saveClientUsageCursor(ctx, nextUsageCursor(page)); err != nil {
			return err
		}
	}
	if page.HasMore {
		return river.JobSnooze(time.Second)
	}
	return river.JobSnooze(time.Minute)
}

func nextUsageCursor(page ClientUsagePage) string {
	if next := strings.TrimSpace(page.NextCursor); next != "" {
		return next
	}
	last := page.Usage[len(page.Usage)-1]
	return last.CreatedAt + "|" + last.UsageID
}

// mergeContinuousClientUsage keeps the raw remote evidence in Sentry while
// sending one billing interval to exchange for a continuous online run. This
// prevents a heartbeat-sized page from becoming a row (and a separately
// rounded charge) for every short sample. The batch key is deterministic, so
// a worker retry cannot create a second charge for the same page.
func mergeContinuousClientUsage(usages []ClientUsage, maxSeconds int64) []ClientUsage {
	if len(usages) < 2 {
		return usages
	}
	if maxSeconds <= 0 {
		maxSeconds = 31 * 24 * 60 * 60
	}
	out := make([]ClientUsage, 0, len(usages))
	for _, usage := range usages {
		if len(out) == 0 {
			out = append(out, usage)
			continue
		}
		last := &out[len(out)-1]
		start, startErr := time.Parse(time.RFC3339Nano, usage.StartedAt)
		end, endErr := time.Parse(time.RFC3339Nano, last.EndedAt)
		continuous := startErr == nil && endErr == nil && end.Equal(start)
		sameSource := last.AccountID == usage.AccountID && last.KeyID == usage.KeyID && last.ClientID == usage.ClientID
		sameSystem := strings.EqualFold(strings.TrimSpace(systemIDValue(last.SystemID)), strings.TrimSpace(systemIDValue(usage.SystemID)))
		withinGrant := last.DurationSeconds > 0 && usage.DurationSeconds > 0 && last.DurationSeconds <= maxSeconds-usage.DurationSeconds
		if !continuous || !sameSource || !sameSystem || !withinGrant {
			out = append(out, usage)
			continue
		}
		last.EndedAt = usage.EndedAt
		last.DurationSeconds += usage.DurationSeconds
		last.CreatedAt = usage.CreatedAt
		last.UsageID = stableUUID("sentry-client-usage-batch:" + last.UsageID + ":" + usage.UsageID)
	}
	return out
}

func (s *Service) clientUsageCursor(ctx context.Context) (string, error) {
	var cursor string
	err := s.Pool.QueryRow(ctx, `SELECT cursor FROM sentry_client_usage_reconcile_state WHERE id=1`).Scan(&cursor)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return cursor, err
}

func (s *Service) saveClientUsageCursor(ctx context.Context, cursor string) error {
	_, err := s.Pool.Exec(ctx, `INSERT INTO sentry_client_usage_reconcile_state(id,cursor,updated_at) VALUES(1,$1,now()) ON CONFLICT(id) DO UPDATE SET cursor=EXCLUDED.cursor,updated_at=now()`, cursor)
	return err
}

func (s *Service) settleClientUsage(ctx context.Context, usage ClientUsage) error {
	if strings.TrimSpace(usage.UsageID) == "" || strings.TrimSpace(usage.AccountID) == "" || strings.TrimSpace(usage.KeyID) == "" || usage.DurationSeconds <= 0 {
		return ErrInvalid
	}
	started, err := time.Parse(time.RFC3339Nano, usage.StartedAt)
	if err != nil {
		return ErrInvalid
	}
	ended, err := time.Parse(time.RFC3339Nano, usage.EndedAt)
	if err != nil || !ended.After(started) || ended.Sub(started)%time.Second != 0 || int64(ended.Sub(started)/time.Second) != usage.DurationSeconds {
		return ErrInvalid
	}
	policy, err := s.currentAlertPolicy(ctx)
	if err != nil {
		return err
	}
	if !policyValid(policy) || usage.DurationSeconds > policy.MaxGrantSeconds {
		return ErrInvalid
	}
	grantID := stableUUID("sentry-client-grant:" + usage.UsageID)
	reserveKey := stableUUID("sentry-client-reserve:" + usage.UsageID)
	expiresAt := time.Now().UTC().Add(policy.GrantTTL)
	if candidate := ended.UTC().Add(policy.GrantTTL); candidate.After(expiresAt) {
		expiresAt = candidate
	}
	if settlement, ok := s.AlertSettlement.(CumulativeAlertSettlement); ok {
		return settlement.SettleClientUsage(ctx, ClientUsageSettlement{
			UsageID: usage.UsageID, GrantID: grantID, AccountID: usage.AccountID, SystemID: systemIDValue(usage.SystemID),
			ReserveKey: reserveKey, IntervalKey: stableUUID("sentry-client-interval:" + usage.UsageID), SettleKey: stableUUID("sentry-client-settle:" + usage.UsageID),
			PriceVersion: policy.PriceVersion, UnitSeconds: policy.UnitSeconds, UnitPriceMinor: policy.UnitPriceMinor,
			DurationSeconds: usage.DurationSeconds, StartedAt: started, EndedAt: ended, ExpiresAt: expiresAt,
		})
	}
	var reserveErr error
	if systemID := systemIDValue(usage.SystemID); systemID != "" {
		funding, ok := s.AlertFunding.(AlertSystemGrantFunding)
		if !ok {
			return ErrRemoteUnavailable
		}
		reserveErr = funding.ReserveAlertTimeForSystem(ctx, grantID, usage.AccountID, reserveKey, systemID, policy.PriceVersion, policy.UnitSeconds, policy.UnitPriceMinor, usage.DurationSeconds, expiresAt)
	} else {
		reserveErr = s.AlertFunding.ReserveAlertTime(ctx, grantID, usage.AccountID, reserveKey, policy.PriceVersion, policy.UnitSeconds, policy.UnitPriceMinor, usage.DurationSeconds, expiresAt)
	}
	if reserveErr != nil {
		return reserveErr
	}
	intervalKey := stableUUID("sentry-client-interval:" + usage.UsageID)
	if err := s.AlertSettlement.ReserveAlertInterval(ctx, grantID, usage.UsageID, intervalKey, started, ended); err != nil {
		return err
	}
	return s.AlertSettlement.SettleAlertInterval(ctx, grantID, usage.UsageID, stableUUID("sentry-client-settle:"+usage.UsageID))
}

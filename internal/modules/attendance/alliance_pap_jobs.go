package attendance

import (
	"context"
	"time"

	"github.com/riverqueue/river"
	jobs "glorynavy.local/seat/internal/platform/jobs"
)

type alliancePAPDispatchArgs struct{}

func (alliancePAPDispatchArgs) Kind() string { return "attendance.alliance-pap.v1" }

type alliancePAPWorker struct {
	river.WorkerDefaults[alliancePAPDispatchArgs]
	service *Service
	enabled bool
}

const alliancePAPInterval = 30 * time.Minute

// ActiveUnique prevents a periodic run from starting while a retry is queued.
// Allow a slow collector to finish before retrying, but never skip an entire
// polling interval just because an earlier outage lasted several hours.
func (*alliancePAPWorker) NextRetry(job *river.Job[alliancePAPDispatchArgs]) time.Time {
	delay := 2 * time.Minute << min(len(job.Errors), 4)
	return time.Now().UTC().Add(min(delay, alliancePAPInterval))
}

func (w *alliancePAPWorker) Work(ctx context.Context, _ *river.Job[alliancePAPDispatchArgs]) error {
	if !w.enabled || w.service.AlliancePAP.URL == "" || w.service.AlliancePAP.AuthFile == "" {
		return river.JobSnooze(time.Hour)
	}
	bounded, cancel := context.WithTimeout(ctx, 55*time.Second)
	defer cancel()
	return w.service.SyncAlliancePAP(bounded)
}

func alliancePAPPeriodic(service *Service, enabled bool) *river.PeriodicJob {
	return river.NewPeriodicJob(river.PeriodicInterval(alliancePAPInterval), func() (river.JobArgs, *river.InsertOpts) {
		return alliancePAPDispatchArgs{}, &river.InsertOpts{Queue: "attendance", UniqueOpts: jobs.ActiveUnique()}
	}, &river.PeriodicJobOpts{RunOnStart: enabled && service.AlliancePAP.URL != "" && service.AlliancePAP.AuthFile != ""})
}

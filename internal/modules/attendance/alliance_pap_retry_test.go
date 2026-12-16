package attendance

import (
	"testing"
	"time"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
)

func TestAlliancePAPRetryBoundedByPollingInterval(t *testing.T) {
	var worker river.Worker[alliancePAPDispatchArgs] = &alliancePAPWorker{}
	for previous, minutes := range map[int]int{0: 2, 1: 4, 2: 8, 3: 16, 4: 30, 13: 30, 24: 30} {
		job := &river.Job[alliancePAPDispatchArgs]{JobRow: &rivertype.JobRow{
			Attempt: previous + 1,
			Errors:  make([]rivertype.AttemptError, previous),
		}}
		delay := time.Duration(minutes) * time.Minute
		earliest := time.Now().Add(delay)
		retry := worker.NextRetry(job)
		if retry.Before(earliest) || retry.After(time.Now().Add(delay)) {
			t.Errorf("after %d prior errors: retry at %v, want delay %v", previous, retry, delay)
		}
	}
}

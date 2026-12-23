package attendance

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
)

func TestOnlineMembersByAccountAndWeek(t *testing.T) {
	since := time.Date(2026, 12, 21, 0, 0, 0, 0, time.FixedZone("UTC+08", 8*3600))
	at := func(day, minute int) time.Time {
		return since.AddDate(0, 0, day).Add(time.Duration(minute) * time.Minute).UTC()
	}
	samples := map[string]int64{
		"2026-12-21": 6, "2026-12-27": 2, "2026-12-28": 3, "2027-01-01": 2, "2027-01-05": 1,
	}
	report := OnlineReport{Since: since}
	accounts := map[string]*OnlineMember{"pilot": {}, "wing": {}, "inactive": {}}
	report.aggregateOnline(28, samples, accounts, map[string][]span{
		"pilot": {
			{at(7, -1), at(7, 1)},                      // Cross midnight between the first two weeks.
			{at(0, 1), at(0, 4)}, {at(0, 2), at(0, 5)}, // Overlapping characters.
			{at(0, 8), at(0, 9)}, {at(11, 20), at(11, 21)},
		},
		"wing": {{at(7, 1), at(7, 2)}},
	})
	check := func(date string, actual *int, want int) {
		t.Helper()
		if actual == nil || *actual != want {
			t.Errorf("%s: got %v, want %d", date, actual, want)
		}
	}
	check("whole period", report.OnlineMembers, 2)
	if len(report.Weeks) != 4 || len(report.Days) != 28 {
		t.Fatalf("unexpected coverage: %+v", report)
	}
	for i, want := range []int{1, 2, 0} {
		w := report.Weeks[i]
		if w.Date != since.AddDate(0, 0, i*7).Format(time.DateOnly) {
			t.Errorf("week %d starts on %s", i, w.Date)
		}
		check(w.Date, w.OnlineMembers, want)
	}
	for i, want := range map[int]int{0: 1, 6: 1, 7: 2, 11: 1, 15: 0} {
		check(report.Days[i].Date, report.Days[i].OnlineMembers, want)
	}
	if report.Days[1].OnlineMembers != nil || report.Weeks[3].OnlineMembers != nil {
		t.Fatal("missing observations must leave day and week counts unknown")
	}
	if report.Seconds != 540 || accounts["pilot"].Seconds != 480 || report.Days[6].Seconds != 60 || report.Days[7].Seconds != 120 {
		t.Fatalf("unexpected account union: %+v", report)
	}
}

func TestOnlineMembersMissingObservations(t *testing.T) {
	for _, n := range []int{7, 28, 30} {
		report := OnlineReport{Since: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)}
		report.aggregateOnline(n, nil, nil, nil)
		raw, err := json.Marshal(report)
		if err != nil {
			t.Fatal(err)
		}
		var body map[string]json.RawMessage
		if err := json.Unmarshal(raw, &body); err != nil {
			t.Fatal(err)
		}
		_, hasWeeks := body["weeks"]
		if string(body["online_members"]) != "null" || len(report.Days) != n || hasWeeks != (n == 28) {
			t.Fatalf("unexpected %d-day response: %s", n, raw)
		}
	}
}

func TestOnlineMembersReportUsesScopedBindings(t *testing.T) {
	s, f := attendanceFixture(t)
	ctx := context.Background()
	day := time.Now().In(time.FixedZone("UTC+08", 8*3600)).AddDate(0, 0, -1)
	f.data = eve.OnlineData{
		Counts: []eve.SampleCount{
			{CharacterID: 1, Day: day.Format(time.DateOnly), Count: 2},
			{CharacterID: 2, Day: day.Format(time.DateOnly), Count: 2},
			{CharacterID: 4, Day: day.Format(time.DateOnly), Count: 2},
		},
		Spans: []eve.OnlineSpan{
			{CharacterID: 1, Start: day, End: day.Add(time.Minute)},
			{CharacterID: 2, Start: day, End: day.Add(time.Minute)},
			{CharacterID: 4, Start: day, End: day.Add(time.Minute)},
		},
	}
	for _, n := range []int{7, 28, 30} {
		report, err := s.Report(ctx, manager, "", 0, n)
		if err != nil {
			t.Fatal(err)
		}
		if report.OnlineMembers == nil || *report.OnlineMembers != 1 || report.Seconds != 60 || report.ObservedCharacters != 2 || report.Days[n-2].Samples != 4 {
			t.Fatalf("unexpected %d-day report: %+v", n, report)
		}
	}
	if _, err := s.Report(ctx, manager, "", 0, 29); !errors.Is(err, ErrInvalid) {
		t.Fatal("invalid period accepted", err)
	}
	s.ReportBindings = func(context.Context, string, string, int64) ([]Binding, error) {
		return nil, pgx.ErrNoRows
	}
	if _, err := s.Report(ctx, member, "", 10, 28); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatal("inaccessible corporation", err)
	}
}

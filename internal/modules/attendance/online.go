package attendance

import (
	"context"
	"crypto/subtle"
	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"slices"
	"sort"
	"time"
)

type Day struct {
	Samples       int64   `json:"samples"`
	Date          string  `json:"date"`
	Seconds       float64 `json:"seconds"`
	OnlineMembers *int    `json:"online_members"`
}
type OnlineWeek struct {
	Date          string `json:"date"`
	OnlineMembers *int   `json:"online_members"`
}
type OnlineMember struct {
	Samples    int64                 `json:"samples"`
	UserID     string                `json:"user_id"`
	Name       string                `json:"name"`
	Seconds    float64               `json:"seconds"`
	Characters []eve.OnlineCharacter `json:"characters"`
}
type OnlineReport struct {
	Since              time.Time      `json:"since"`
	Until              time.Time      `json:"until"`
	Days               []Day          `json:"days"`
	Weeks              []OnlineWeek   `json:"weeks,omitempty"`
	OnlineMembers      *int           `json:"online_members"`
	Members            []OnlineMember `json:"members"`
	Seconds            float64        `json:"seconds"`
	ObservedCharacters int            `json:"observed_characters"`
	Estimated          bool           `json:"estimated"`
}
type span struct{ start, end time.Time }

func union(spans []span) []span {
	sort.Slice(spans, func(i, j int) bool { return spans[i].start.Before(spans[j].start) })
	result := []span{}
	for _, s := range spans {
		if !s.end.After(s.start) {
			continue
		}
		n := len(result)
		if n == 0 || s.start.After(result[n-1].end) {
			result = append(result, s)
		} else if s.end.After(result[n-1].end) {
			result[n-1].end = s.end
		}
	}
	return result
}

// Report uses the account union, not the sum of character durations. Chinese
// calendar days are fixed UTC+08:00; unknown gaps never become online intervals.
func (s *Service) Report(ctx context.Context, user, member string, corp int64, days int) (OnlineReport, error) {
	now := time.Now()
	zone := time.FixedZone("UTC+08:00", 8*3600)
	local := now.In(zone)
	since := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, zone).AddDate(0, 0, -days+1)
	result := OnlineReport{Since: since, Until: now, Days: []Day{}, Members: []OnlineMember{}, Estimated: true}
	if days != 7 && days != 28 && days != 30 {
		return result, ErrInvalid
	}
	bindings, err := s.ReportBindings(ctx, user, member, corp)
	if err != nil {
		return result, err
	}
	if len(bindings) > 2000 {
		return result, ErrInvalid
	}
	ids := make([]int64, 0, len(bindings))
	for _, b := range bindings {
		ids = append(ids, b.ID)
	}
	// Recheck administrator/role visibility, which is independent of binding locks.
	again, err := s.ReportBindings(ctx, user, member, corp)
	if err != nil {
		return result, err
	}
	current := map[int64]string{}
	for _, b := range again {
		current[b.ID] = b.UserID
	}
	for _, b := range bindings {
		if current[b.ID] != b.UserID {
			return result, pgx.ErrNoRows
		}
	}
	// Prevent an unlink/rebind between object authorization and reading samples.
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(context.Background())
	locked, err := s.Bindings(ctx, tx, ids)
	if err != nil {
		return result, err
	}
	if len(locked) != len(bindings) {
		return result, pgx.ErrNoRows
	}
	owners := map[int64]Binding{}
	for _, b := range locked {
		owners[b.ID] = b
	}
	for _, b := range bindings {
		v, ok := owners[b.ID]
		if !ok || v.UserID != b.UserID || subtle.ConstantTimeCompare(v.OwnerHash, b.OwnerHash) != 1 {
			return result, pgx.ErrNoRows
		}
	}
	data, err := s.EVE.OnlineDataTx(ctx, tx, ids, since, now, corp)
	if err != nil {
		return result, err
	}
	accounts := map[string]*OnlineMember{}
	for _, b := range bindings {
		if accounts[b.UserID] == nil {
			accounts[b.UserID] = &OnlineMember{UserID: b.UserID, Name: b.Name, Characters: []eve.OnlineCharacter{}}
		}
	}
	observed := map[int64]eve.OnlineCharacter{}
	for _, c := range data.Characters {
		observed[c.ID] = c
	}
	for _, b := range bindings {
		c, ok := observed[b.ID]
		if !ok {
			c = eve.OnlineCharacter{ID: b.ID, State: "unknown"}
		}
		c.Name = b.Name
		accounts[b.UserID].Characters = append(accounts[b.UserID].Characters, c)

	}
	accountSpans := map[string][]span{}
	for _, p := range data.Spans {
		if b, ok := owners[p.CharacterID]; ok {
			accountSpans[b.UserID] = append(accountSpans[b.UserID], span{p.Start, p.End})
		}
	}
	sampleCounts := map[string]int64{}
	sampled := map[int64]bool{}
	for _, c := range data.Counts {
		if b, ok := owners[c.CharacterID]; ok && c.Count > 0 {
			sampleCounts[c.Day] += c.Count
			sampled[c.CharacterID] = true
			accounts[b.UserID].Samples += c.Count
		}
	}
	result.ObservedCharacters = len(sampled)
	result.aggregateOnline(days, sampleCounts, accounts, accountSpans)
	for _, m := range accounts {
		slices.SortFunc(m.Characters, func(a, b eve.OnlineCharacter) int {
			if a.ID < b.ID {
				return -1
			}
			if a.ID > b.ID {
				return 1
			}
			return 0
		})
		result.Members = append(result.Members, *m)
	}
	sort.Slice(result.Members, func(i, j int) bool {
		a, b := result.Members[i], result.Members[j]
		if a.Seconds != b.Seconds {
			return a.Seconds > b.Seconds
		}
		return a.UserID < b.UserID
	})
	return result, nil
}

// aggregateOnline counts the same scoped intervals as the duration report.
// Since is midnight in fixed UTC+8. Each week is seven consecutive calendar
// days starting from Since, including today's partial day in the last week.
func (r *OnlineReport) aggregateOnline(days int, samples map[string]int64, accounts map[string]*OnlineMember, accountSpans map[string][]span) {
	r.Days = make([]Day, days)
	for i := range r.Days {
		date := r.Since.AddDate(0, 0, i).Format(time.DateOnly)
		r.Days[i] = Day{Date: date, Samples: samples[date]}
		if days == 28 && i%7 == 0 {
			r.Weeks = append(r.Weeks, OnlineWeek{Date: date})
		}
		// No successful observations leave the count null, including for
		// a whole week or report with no coverage.
		if samples[date] > 0 {
			r.Days[i].OnlineMembers = new(int)
			if r.OnlineMembers == nil {
				r.OnlineMembers = new(int)
			}
			if days == 28 && r.Weeks[i/7].OnlineMembers == nil {
				r.Weeks[i/7].OnlineMembers = new(int)
			}
		}
	}
	for account, spans := range accountSpans {
		// union visits this account's intervals in time order. Remembering
		// the last day avoids separate sets of account IDs per day and week.
		last := -1
		for _, p := range union(spans) {
			for cursor := p.start; cursor.Before(p.end); {
				i := int(cursor.Sub(r.Since) / (24 * time.Hour))
				if i < 0 || i >= days {
					break
				}
				end := r.Since.AddDate(0, 0, i+1)
				if p.end.Before(end) {
					end = p.end
				}
				seconds := end.Sub(cursor).Seconds()
				r.Days[i].Seconds += seconds
				accounts[account].Seconds += seconds
				r.Seconds += seconds
				if last != i && r.Days[i].OnlineMembers != nil {
					*r.Days[i].OnlineMembers++
					if last < 0 {
						*r.OnlineMembers++
					}
					if days == 28 && (last < 0 || last/7 != i/7) {
						*r.Weeks[i/7].OnlineMembers++
					}
					last = i
				}
				cursor = end
			}
		}
	}
}

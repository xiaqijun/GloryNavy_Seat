package attendance

import (
	"context"

	"glorynavy.local/seat/internal/modules/attendance/internal/store"
)

// Keep the fleet notice projection out of participant and historical event lists.
type recentEvent struct {
	Event
	SolarSystem string `json:"solar_system,omitempty"`
	Doctrine    string `json:"doctrine,omitempty"`
	Commander   string `json:"commander,omitempty"`
}

type recentEventList struct {
	Events     []recentEvent `json:"events"`
	NextCursor string        `json:"next_cursor"`
}

func (s *Service) recentEvents(ctx context.Context, user string, corp int64) (recentEventList, error) {
	var list recentEventList
	if err := s.require(ctx, user, corp); err != nil {
		return list, err
	}
	rows, err := store.RecentEvents(ctx, s.Pool, corp)
	if err != nil {
		return list, err
	}
	list.Events = make([]recentEvent, 0, len(rows))
	for _, row := range rows {
		e := event(row.AttendanceEvent)
		e.Participants, e.CanManage = row.Participants, true
		list.Events = append(list.Events, recentEvent{
			Event: e, SolarSystem: row.SolarSystem, Doctrine: row.Doctrine, Commander: row.Commander,
		})
	}
	return list, nil
}

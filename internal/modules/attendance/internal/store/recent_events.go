package store

import "context"

type RecentEvent struct {
	AttendanceEvent
	Participants int32
	SolarSystem  string
	Doctrine     string
	Commander    string
}

func RecentEvents(ctx context.Context, db DBTX, corporationID int64) ([]RecentEvent, error) {
	// Select the dashboard window before counting participants or joining notices.
	rows, err := db.Query(ctx, `SELECT e.id, e.corporation_id, e.title, e.starts_at, e.state,
		e.version, e.ends_at, e.pap_points, e.pap_issued,
		(SELECT count(DISTINCT a.account_id)::int FROM attendance_entries a
		 WHERE a.event_id=e.id AND a.present),
		coalesce(n.solar_system,''), coalesce(n.doctrine,''), coalesce(n.commander,'')
	FROM (
		SELECT * FROM attendance_events
		WHERE corporation_id=$1 AND starts_at<=now()
		ORDER BY starts_at DESC, id DESC LIMIT 11
	) e
	LEFT JOIN attendance_fleet_notices n ON n.event_id=e.id
	ORDER BY e.starts_at DESC, e.id DESC`, corporationID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []RecentEvent
	for rows.Next() {
		var e RecentEvent
		if err := rows.Scan(&e.ID, &e.CorporationID, &e.Title, &e.StartsAt, &e.State,
			&e.Version, &e.EndsAt, &e.PapPoints, &e.PapIssued, &e.Participants,
			&e.SolarSystem, &e.Doctrine, &e.Commander); err != nil {
			return nil, err
		}
		result = append(result, e)
	}
	return result, rows.Err()
}

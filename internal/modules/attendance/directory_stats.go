package attendance

import (
	"context"
	"crypto/subtle"
	"errors"
	"net/http"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"glorynavy.local/seat/internal/modules/attendance/internal/store"
)

type directoryEntry struct {
	UserID string `json:"user_id"`
	Name   string `json:"name"`
	Online *bool  `json:"online"`
	PAP    *int64 `json:"pap"`
}

func (h Handler) directoryStats(w http.ResponseWriter, r *http.Request) {
	ids := r.URL.Query()["user_id"]
	items, err := h.Service.directoryStats(r.Context(), h.User(r), ids)
	respond(w, r, map[string]any{"items": items}, err)
}

// Limit the projection to one page. Member data is admin-only even when an
// operator has access.manage or can see an individual corporation's attendance.
func (s *Service) directoryStats(ctx context.Context, actor string, ids []string) ([]directoryEntry, error) {
	if s.Administrator == nil {
		return nil, pgx.ErrNoRows
	}
	allowed, err := s.Administrator(ctx, actor)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, pgx.ErrNoRows
	}
	if len(ids) < 1 || len(ids) > 25 {
		return nil, ErrInvalid
	}
	for i, id := range ids {
		key, err := uuid(id)
		if err != nil || key.String() != id || slices.Contains(ids[:i], id) {
			return nil, ErrInvalid
		}
	}

	// Use the existing owner-checked member visibility projection. Only valid
	// bindings will be used for both the display names and attendance data.
	byCharacter := make(map[int64]Binding)
	var characters []int64
	var targets []string
	var accounts []pgtype.UUID
	for _, id := range ids {
		bindings, err := s.ReportBindings(ctx, actor, id, 0)
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if len(bindings) == 0 {
			continue
		}
		for _, b := range bindings {
			if b.UserID != id {
				return nil, pgx.ErrNoRows
			}
			if _, exists := byCharacter[b.ID]; exists {
				return nil, pgx.ErrNoRows
			}
			byCharacter[b.ID] = b
			characters = append(characters, b.ID)
		}
		key, _ := uuid(id)
		accounts = append(accounts, key)
		targets = append(targets, id)
	}
	result := make([]directoryEntry, 0, len(targets))
	if len(targets) == 0 {
		return result, nil
	}
	if len(characters) > 2000 {
		return nil, ErrInvalid
	}
	var names map[string]string
	if s.AlliancePAPMemberNames != nil {
		names, err = s.AlliancePAPMemberNames(ctx, targets)
		if err != nil {
			return nil, err
		}
	}
	scope, err := s.Corporations(ctx, actor)
	if err != nil {
		return nil, err
	}
	var corps []int64
	for _, corp := range scope {
		if err := s.require(ctx, actor, corp.ID); err != nil {
			return nil, err
		}
		corps = append(corps, corp.ID)
	}
	allowed, err = s.Administrator(ctx, actor)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, pgx.ErrNoRows
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(context.Background())
	slices.Sort(characters)
	locked, err := s.Bindings(ctx, tx, characters)
	if err != nil {
		return nil, err
	}
	if len(locked) != len(characters) {
		return nil, pgx.ErrNoRows
	}
	for _, b := range locked {
		original, ok := byCharacter[b.ID]
		if !ok || original.UserID != b.UserID || subtle.ConstantTimeCompare(original.OwnerHash, b.OwnerHash) != 1 {
			return nil, pgx.ErrNoRows
		}
	}
	now := time.Now().In(time.FixedZone("Asia/Shanghai", 8*3600))
	start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())
	until := time.Date(now.Year(), now.Month(), now.Day()+1, 0, 0, 0, 0, now.Location())
	points, err := store.DirectoryPAP(ctx, tx, accounts, corps, start, until)
	if err != nil {
		return nil, err
	}
	data, err := s.EVE.OnlineDataTx(ctx, tx, characters, now.Add(-3*time.Minute), now)
	if err != nil {
		return nil, err
	}
	states := make(map[int64]string)
	for _, c := range data.Characters {
		states[c.ID] = c.State
	}
	for _, id := range targets {
		row := directoryEntry{UserID: id, Name: names[id]}
		if len(corps) > 0 {
			n := points[id]
			row.PAP = &n
		}
		// One online character is sufficient. An unknown, missing or stale
		// sample precludes reporting the entire account as offline.
		online, known := false, true
		for _, b := range locked {
			if b.UserID != id {
				continue
			}
			switch states[b.ID] {
			case "online":
				online = true
			case "offline":
			default:
				known = false
			}
		}
		if online || known {
			row.Online = &online
		}
		result = append(result, row)
	}
	return result, tx.Commit(ctx)
}

package eve

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"glorynavy.local/seat/internal/modules/eve/internal/store"
)

type structureObservation struct {
	corporationID   int64
	corporationName string
	observedAt      time.Time
	validUntil      time.Time
	payload         []byte
}

func (s *SyncService) collectStructures(ctx context.Context, _ store.EveSyncTarget, c store.EveCredential) (syncResult, error) {
	var result syncResult
	a, err := s.auth.Get(ctx, c.CharacterID)
	if err != nil {
		return result, err
	}
	if a.CorporationID <= 0 || (a.State != "ready" && a.State != "retry") || !a.ValidUntil.After(time.Now()) {
		return result, syncFault{Reason: "authorization_pending", Temporary: true}
	}
	if (a.CEOID != c.CharacterID && !slices.Contains(a.Roles, "Director")) ||
		(!slices.Contains(a.Scopes, CorporationStructuresScope) && !slices.Contains(a.Scopes, CorporationStarbasesScope)) {
		return result, syncFault{Reason: "missing_role", Temporary: true}
	}
	rows, err := s.auth.ReadCorporationStructures(ctx, c.CharacterID, a.CorporationID)
	if err != nil {
		return result, err
	}
	payload, err := json.Marshal(rows)
	if err != nil {
		return result, err
	}
	observed := time.Now().UTC()
	for _, row := range rows {
		if row.ObservedAt.After(observed) {
			observed = row.ObservedAt
		}
	}
	result.next = time.Now().Add(time.Hour)
	// Cover dispatch and fetch latency. Reads still require a current role,
	// owner and grant independently of this data freshness window.
	result.structures = &structureObservation{corporationID: a.CorporationID, corporationName: a.CorporationName, observedAt: observed, validUntil: result.next.Add(5 * time.Minute), payload: payload}
	return result, nil
}

const (
	CorporationStarbasesScope  = "esi-corporations.read_starbases.v1"
	CorporationStructuresScope = "esi-corporations.read_structures.v1"
	UniverseStructuresScope    = "esi-universe.read_structures.v1"
)

// Structure is a read-only projection of an EVE corporation building. The
// payload deliberately keeps game IDs as IDs; names are resolved by SDE or
// the game client and are never guessed by this API.
type Structure struct {
	CorporationID   int64              `json:"corporation_id,string"`
	CorporationName string             `json:"corporation_name"`
	Kind            string             `json:"kind"`
	ID              int64              `json:"id,string"`
	Name            string             `json:"name"`
	TypeID          int64              `json:"type_id,string"`
	TypeName        string             `json:"type_name,omitempty"`
	SolarSystemID   int64              `json:"solar_system_id,string"`
	SolarSystemName string             `json:"solar_system_name,omitempty"`
	State           string             `json:"state"`
	FuelExpires     *time.Time         `json:"fuel_expires,omitempty"`
	ProfileID       int64              `json:"profile_id,string,omitempty"`
	UnanchorsAt     *time.Time         `json:"unanchors_at,omitempty"`
	Services        []StructureService `json:"services,omitempty"`
	Fuel            []StructureFuel    `json:"fuel,omitempty"`
	ObservedAt      time.Time          `json:"observed_at"`
	SourceCharacter int64              `json:"source_character_id,string"`
}

type StructureService struct {
	Name  string `json:"name"`
	State string `json:"state"`
}

type StructureFuel struct {
	TypeID   int64  `json:"type_id,string"`
	Name     string `json:"name,omitempty"`
	Quantity int64  `json:"quantity"`
}

type structureListItem struct {
	StructureID   int64              `json:"structure_id"`
	Name          string             `json:"name"`
	TypeID        int64              `json:"type_id"`
	SolarSystemID int64              `json:"solar_system_id"`
	State         string             `json:"state"`
	FuelExpires   *time.Time         `json:"fuel_expires"`
	ProfileID     int64              `json:"profile_id"`
	UnanchorsAt   *time.Time         `json:"unanchors_at"`
	Services      []StructureService `json:"services"`
}

type starbaseListItem struct {
	StarbaseID   int64      `json:"starbase_id"`
	SystemID     int64      `json:"system_id"`
	TypeID       int64      `json:"type_id"`
	State        string     `json:"state"`
	MoonID       int64      `json:"moon_id"`
	OnlinedAt    *time.Time `json:"onlined_at"`
	ReinforcedAt *time.Time `json:"reinforced_until"`
	UnanchorAt   *time.Time `json:"unanchor_at"`
}

type starbaseDetail struct {
	State       string         `json:"state"`
	OnlineSince *time.Time     `json:"online_since"`
	UnanchorAt  *time.Time     `json:"unanchor_at"`
	Fuel        []starbaseFuel `json:"fuels"`
}

// ESI returns numeric type IDs. Keep this wire type separate from the public
// projection, whose IDs are encoded as strings for the API contract.
type starbaseFuel struct {
	TypeID   int64 `json:"type_id"`
	Quantity int64 `json:"quantity"`
}

// StructureSource is a token-free corporation credential candidate. The host
// must authorize the viewer and validate the current identity binding.
type StructureSource struct {
	CharacterID, Generation, CorporationID, AllianceID, CEOID int64
	CorporationName                                           string
	OwnerHash                                                 []byte
}

// StructureSnapshot is the database-backed building view used by the host.
// The page layer must never call ESI directly; River refreshes these rows.
type StructureSnapshot struct {
	Source     StructureSource
	Rows       []Structure
	ObservedAt time.Time
	ValidUntil time.Time
}

func (s *AuthorizationService) ReadStructureSnapshots(ctx context.Context) ([]StructureSnapshot, error) {
	rows, err := store.New(s.pool).ReadStructureSnapshots(ctx)
	if err != nil {
		return nil, err
	}
	result := make([]StructureSnapshot, 0, len(rows))
	for _, r := range rows {
		var items []Structure
		if err := json.Unmarshal(r.Payload, &items); err != nil {
			return nil, err
		}
		result = append(result, StructureSnapshot{
			Source: StructureSource{CharacterID: r.CharacterID, Generation: r.Generation, CorporationID: r.CorporationID, CorporationName: r.CorporationName, AllianceID: r.AllianceID, CEOID: r.CeoID, OwnerHash: r.OwnerHash},
			Rows:   items, ObservedAt: r.ObservedAt.Time, ValidUntil: r.ValidUntil.Time,
		})
	}
	return result, nil
}

func (s *AuthorizationService) StructureSources(ctx context.Context) ([]StructureSource, error) {
	rows, err := store.New(s.pool).StructureSources(ctx)
	if err != nil {
		return nil, err
	}
	result := make([]StructureSource, 0, len(rows))
	for _, r := range rows {
		result = append(result, StructureSource{r.CharacterID, r.GrantGeneration, r.CorporationID, r.AllianceID, r.CeoID, r.CorporationName, r.OwnerHash})
	}
	return result, nil
}

func (s *AuthorizationService) StructureSourceValid(ctx context.Context, source StructureSource) (bool, error) {
	rows, err := s.StructureSources(ctx)
	if err != nil {
		return false, err
	}
	for _, r := range rows {
		if r.CharacterID == source.CharacterID && r.CorporationID == source.CorporationID && r.Generation == source.Generation && slices.Equal(r.OwnerHash, source.OwnerHash) {
			return true, nil
		}
	}
	return false, nil
}

// Consecutive list/detail calls can share a 200 ms local rate bucket. Wait
// briefly outside the publish transaction, always re-entering the limiter.
// Leave longer waits and repeated contention to River.
func (s *AuthorizationService) structureRequest(ctx context.Context, req ESIRequest, out any) (ESIResponse, error) {
	for attempt := 0; ; attempt++ {
		response, err := s.esi.Request(ctx, req, out)
		var retry retryError
		if attempt >= 3 || !errors.As(err, &retry) {
			return response, err
		}
		delay := time.Until(retry.Until)
		if delay > 250*time.Millisecond {
			return response, err
		}
		timer := time.NewTimer(max(delay, 0) + time.Millisecond)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ESIResponse{}, ctx.Err()
		case <-timer.C:
		}
	}
}

// ReadCorporationStructures reads the current ESI view for one corporation.
// ESI's shared cache applies the endpoint TTL (currently one hour), so this
// method does not perform a request inside a business write transaction.
func (s *AuthorizationService) ReadCorporationStructures(ctx context.Context, characterID, corporationID int64) ([]Structure, error) {
	if s == nil || s.pool == nil || s.esi == nil || characterID <= 0 || corporationID <= 0 {
		return nil, errors.New("structures unavailable")
	}
	a, err := s.Get(ctx, characterID)
	if err != nil || a.CorporationID != corporationID || (a.State != "ready" && a.State != "retry") || !a.ValidUntil.After(time.Now()) {
		return nil, errors.New("structure authorization unavailable")
	}
	if !slices.Contains(a.Scopes, CorporationStructuresScope) && !slices.Contains(a.Scopes, CorporationStarbasesScope) {
		return nil, errors.New("structure scope missing")
	}
	var generation int64
	if err = s.pool.QueryRow(ctx, "SELECT grant_generation FROM eve_credentials WHERE character_id=$1", characterID).Scan(&generation); err != nil || generation <= 0 {
		return nil, errors.New("structure authorization unavailable")
	}
	observed := time.Now().UTC()
	items := []Structure{}
	if slices.Contains(a.Scopes, CorporationStructuresScope) {
		var rows []structureListItem
		response, e := s.structureRequest(ctx, ESIRequest{Method: "GET", Path: fmt.Sprintf("/corporations/%d/structures/", corporationID), CharacterID: characterID, Generation: generation, Scopes: []string{CorporationStructuresScope}}, &rows)
		if e != nil {
			return nil, e
		}
		if rows == nil {
			return nil, syncFault{Reason: "invalid_response", Status: 200, Temporary: true}
		}
		if !response.ValidatedAt.IsZero() {
			observed = response.ValidatedAt
		}
		for _, row := range rows {
			if row.StructureID <= 0 {
				continue
			}
			if row.SolarSystemID <= 0 && slices.Contains(a.Scopes, UniverseStructuresScope) {
				var detail struct {
					Name          string `json:"name"`
					SolarSystemID int64  `json:"solar_system_id"`
					TypeID        int64  `json:"type_id"`
				}
				if _, e := s.esi.Request(ctx, ESIRequest{Method: "GET", Path: fmt.Sprintf("/universe/structures/%d/", row.StructureID), CharacterID: characterID, Generation: generation, Scopes: []string{UniverseStructuresScope}}, &detail); e == nil {
					if detail.SolarSystemID > 0 {
						row.SolarSystemID = detail.SolarSystemID
					}
					if row.Name == "" {
						row.Name = detail.Name
					}
					if row.TypeID <= 0 {
						row.TypeID = detail.TypeID
					}
				}
			}
			items = append(items, Structure{CorporationID: corporationID, CorporationName: a.CorporationName, Kind: "upwell", ID: row.StructureID, Name: row.Name, TypeID: row.TypeID, SolarSystemID: row.SolarSystemID, State: row.State, FuelExpires: row.FuelExpires, ProfileID: row.ProfileID, UnanchorsAt: row.UnanchorsAt, Services: row.Services, ObservedAt: observed, SourceCharacter: characterID})
		}
	}
	if slices.Contains(a.Scopes, CorporationStarbasesScope) {
		var rows []starbaseListItem
		response, e := s.structureRequest(ctx, ESIRequest{Method: "GET", Path: fmt.Sprintf("/corporations/%d/starbases/", corporationID), CharacterID: characterID, Generation: generation, Scopes: []string{CorporationStarbasesScope}}, &rows)
		if e != nil {
			return nil, e
		}
		if rows == nil {
			return nil, syncFault{Reason: "invalid_response", Status: 200, Temporary: true}
		}
		if !response.ValidatedAt.IsZero() {
			observed = response.ValidatedAt
		}
		for _, row := range rows {
			if row.StarbaseID <= 0 || row.SystemID <= 0 {
				return nil, syncFault{Reason: "invalid_response", Status: 200, Temporary: true}
			}
			var detail *starbaseDetail
			// ESI requires the POS solar-system query parameter for the detail
			// endpoint; omitting it returns 400 even with a valid Director grant.
			detailResponse, err := s.structureRequest(ctx, ESIRequest{Method: "GET", Path: fmt.Sprintf("/corporations/%d/starbases/%d/?system_id=%d", corporationID, row.StarbaseID, row.SystemID), CharacterID: characterID, Generation: generation, Scopes: []string{CorporationStarbasesScope}}, &detail)
			if err != nil {
				// A removed tower may still appear in the cached list. Keep the
				// last complete snapshot and let the next sync refresh the list.
				var fault syncFault
				if errors.As(err, &fault) && fault.Status == 404 {
					fault.Temporary = true
					return nil, fault
				}
				return nil, err
			}
			if detail == nil {
				return nil, syncFault{Reason: "invalid_response", Status: 200, Temporary: true}
			}
			fuel := make([]StructureFuel, 0, len(detail.Fuel))
			for _, f := range detail.Fuel {
				if f.TypeID <= 0 || f.Quantity < 0 {
					return nil, syncFault{Reason: "invalid_response", Status: 200, Temporary: true}
				}
				fuel = append(fuel, StructureFuel{TypeID: f.TypeID, Quantity: f.Quantity})
			}
			fuelObserved := detailResponse.ValidatedAt
			if fuelObserved.IsZero() {
				fuelObserved = observed
			}
			items = append(items, Structure{CorporationID: corporationID, CorporationName: a.CorporationName, Kind: "pos", ID: row.StarbaseID, TypeID: row.TypeID, SolarSystemID: row.SystemID, State: row.State, UnanchorsAt: row.UnanchorAt, Fuel: fuel, ObservedAt: fuelObserved, SourceCharacter: characterID})
		}
	}
	if len(items) == 0 && !slices.Contains(a.Scopes, CorporationStructuresScope) && !slices.Contains(a.Scopes, CorporationStarbasesScope) {
		return nil, errors.New("structure scope missing")
	}
	return items, nil
}

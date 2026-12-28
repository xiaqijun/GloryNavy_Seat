package loan

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/loan/internal/store"
)

type requestFilter struct {
	before       *store.RequestKey
	limit        int
	corporations []int64
}

type requestPage struct {
	Cases                []store.RequestCase         `json:"cases"`
	Contributions        []store.RequestContribution `json:"contributions"`
	Guarantees           []store.RequestGuarantee    `json:"guarantees"`
	NextBefore           string                      `json:"next_before"`
	AvailableCreditMinor *int64                      `json:"available_credit_minor"`
	LenderCorporations   []string                    `json:"lender_corporations"`
}

func requestCursor(key store.RequestKey) string {
	return fmt.Sprintf("%d.%d.%d", key.CreatedAt.UnixMicro(), key.Kind, key.ID)
}

func parseRequestFilter(raw string) (requestFilter, error) {
	filter := requestFilter{limit: 100}
	query, err := url.ParseQuery(raw)
	if err != nil {
		return filter, ErrInvalid
	}
	for key, values := range query {
		switch key {
		case "limit":
			n, e := number(values[0])
			if len(values) != 1 || e != nil || n > 100 {
				return filter, ErrInvalid
			}
			filter.limit = int(n)
		case "before":
			parts := strings.Split(values[0], ".")
			if len(values) != 1 || len(parts) != 3 {
				return filter, ErrInvalid
			}
			at, e1 := number(parts[0])
			kind, e2 := number(parts[1])
			id, e3 := number(parts[2])
			if e1 != nil || e2 != nil || e3 != nil || at > 253402300799999999 || kind > store.RequestGuaranteeKind {
				return filter, ErrInvalid
			}
			filter.before = &store.RequestKey{CreatedAt: time.UnixMicro(at).UTC(), Kind: int(kind), ID: id}
		case "lender_corporation_id":
			if len(values) > 20 {
				return filter, ErrInvalid
			}
			seen := make(map[int64]bool)
			for _, v := range values {
				id, e := number(v)
				if e != nil {
					return filter, ErrInvalid
				}
				if !seen[id] {
					filter.corporations = append(filter.corporations, id)
					seen[id] = true
				}
			}
		default:
			return filter, ErrInvalid
		}
	}
	return filter, nil
}

func (h Handler) requests(w http.ResponseWriter, r *http.Request) {
	filter, err := parseRequestFilter(r.URL.RawQuery)
	if err != nil {
		respond(w, r, nil, err)
		return
	}
	page, err := h.Service.myRequests(r.Context(), h.User(r), filter)
	respond(w, r, page, err)
}

// The application centre reads a single account snapshot, even for managers.
// In particular it must never call Contributions, which may verify deposits.
func (s *Service) myRequests(ctx context.Context, actor string, filter requestFilter) (requestPage, error) {
	var page requestPage
	if actor == "" {
		return page, ErrForbidden
	}
	tx, err := s.Pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return page, err
	}
	defer tx.Rollback(ctx)
	keys, err := store.RequestKeys(ctx, tx, actor, filter.before, filter.limit+1)
	if err != nil {
		return page, err
	}
	if len(keys) > filter.limit {
		keys = keys[:filter.limit]
		page.NextBefore = requestCursor(keys[len(keys)-1])
	}
	ids := make(map[int][]int64)
	for _, key := range keys {
		ids[key.Kind] = append(ids[key.Kind], key.ID)
	}
	if page.Cases, err = store.RequestCases(ctx, tx, actor, ids[store.RequestCaseKind]); err != nil {
		return page, err
	}
	if page.Guarantees, err = store.RequestGuarantees(ctx, tx, actor, ids[store.RequestGuaranteeKind]); err != nil {
		return page, err
	}
	if page.Contributions, err = store.RequestContributions(ctx, tx, actor, ids[store.RequestContributionKind]); err != nil {
		return page, err
	}
	if page.AvailableCreditMinor, err = requestCredit(ctx, tx, actor); err != nil {
		return page, err
	}
	if err = tx.Commit(ctx); err != nil {
		return page, err
	}

	for i := range page.Cases {
		c := &page.Cases[i]
		if c.State != "submitted" && c.State != "awaiting_acceptance" {
			c.SecurityPending = false
			// Approved cases can still complete an existing collateral delivery.
			c.CollateralPending = c.CollateralPending && c.State == "approved"
			continue
		}
		if page.AvailableCreditMinor != nil && !c.LegacyPending {
			gap := requiredCreditCoverage(*page.AvailableCreditMinor, 0, c.PrincipalMinor)
			amount := max(0, gap-c.CommittedMinor)
			c.SecurityGapMinor = &amount
		}
	}
	// Host callbacks use their own connections. Run only after releasing ours.
	s.requestNames(ctx, &page)
	page.LenderCorporations = []string{}
	if s.CanManagePool != nil {
		for _, id := range filter.corporations {
			ok, checkErr := s.CanManagePool(ctx, actor, "corporation", id)
			if checkErr == nil && ok {
				page.LenderCorporations = append(page.LenderCorporations, strconv.FormatInt(id, 10))
			}
		}
	}
	return page, nil
}

// A missing, stale or provisional evaluation does not mean a zero limit.
func requestCredit(ctx context.Context, db store.DBTX, actor string) (*int64, error) {
	evaluation, err := store.LatestCreditEvaluation(ctx, db, actor)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	policy, err := store.ReadCreditPolicy(ctx, db)
	if err != nil {
		return nil, err
	}
	credit := creditFromEvaluation(evaluation)
	if credit.State != "active" || !creditFresh(credit, policy, time.Now().UTC()) {
		return nil, nil
	}
	used, err := store.UsedResponsibility(ctx, db, actor)
	if err != nil {
		return nil, err
	}
	available := max(0, credit.TotalLimitMinor-used)
	return &available, nil
}

func (s *Service) requestNames(ctx context.Context, page *requestPage) {
	if s.CharacterNames == nil {
		return
	}
	unique := make(map[int64]bool)
	for _, c := range page.Cases {
		unique[c.BorrowerCharacterID] = true
	}
	for _, c := range page.Contributions {
		unique[c.SourceCharacterID] = true
	}
	for _, g := range page.Guarantees {
		unique[g.BorrowerCharacterID] = true
		unique[g.GuarantorCharacterID] = true
	}
	delete(unique, 0)
	if len(unique) == 0 {
		return
	}
	ids := make([]int64, 0, len(unique))
	for id := range unique {
		ids = append(ids, id)
	}
	names, err := s.CharacterNames(ctx, ids)
	if err != nil {
		return
	}
	for i, c := range page.Cases {
		page.Cases[i].BorrowerCharacterName = strings.TrimSpace(names[c.BorrowerCharacterID])
	}
	for i, c := range page.Contributions {
		page.Contributions[i].SourceCharacterName = strings.TrimSpace(names[c.SourceCharacterID])
	}
	for i, g := range page.Guarantees {
		page.Guarantees[i].BorrowerCharacterName = strings.TrimSpace(names[g.BorrowerCharacterID])
		page.Guarantees[i].GuarantorCharacterName = strings.TrimSpace(names[g.GuarantorCharacterID])
	}
}

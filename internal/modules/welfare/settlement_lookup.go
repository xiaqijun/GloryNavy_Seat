package welfare

import (
	"context"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

var settlementLookupReference = regexp.MustCompile(`^BATCH-[0-9]{8}-([0-9]{6,19}|[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12})$`)

// Never treat a malformed lookup as the default recent-batches list.
func parseSettlementLookup(raw string) ([]store.SettlementSelection, string, error) {
	q, err := url.ParseQuery(raw)
	if err != nil || len(q) != 1 {
		return nil, "", ErrInvalid
	}
	if refs, ok := q["reference"]; ok {
		if len(refs) != 1 || !settlementLookupReference.MatchString(refs[0]) {
			return nil, "", ErrInvalid
		}
		return nil, refs[0], nil
	}
	values := q["source"]
	if len(values) == 0 || len(values) > 100 {
		return nil, "", ErrInvalid
	}
	items := make([]store.SettlementSelection, 0, len(values))
	seen := make(map[store.SettlementSelection]bool, len(values))
	for _, value := range values {
		source, rawID, ok := strings.Cut(value, ":")
		id := number(rawID)
		if !ok || (source != "welfare" && source != "exchange") || id == 0 || strconv.FormatInt(id, 10) != rawID {
			return nil, "", ErrInvalid
		}
		item := store.SettlementSelection{Source: source, SourceID: id}
		if !seen[item] {
			items = append(items, item)
			seen[item] = true
		}
	}
	return items, "", nil
}

func (s *Service) resolveSettlements(ctx context.Context, actor, raw string) ([]SettlementBatchSummary, error) {
	if err := s.admin(ctx, actor); err != nil {
		return nil, err
	}
	items, ref, err := parseSettlementLookup(raw)
	if err != nil {
		return nil, err
	}
	rows, err := store.ResolveSettlementBatches(ctx, s.Pool, items, ref)
	if err != nil {
		return nil, err
	}
	return s.settlementSummaries(ctx, rows), nil
}

// Exchange mutations pass their transaction after locking the order. Read-only
// handoff previews use the pool. Never infer the source from a numeric ID.
func (s *Service) MergedExchangeSettlement(ctx context.Context, tx pgx.Tx, id int64) (bool, error) {
	var db store.DB = s.Pool
	if tx != nil {
		db = tx
	}
	return store.MergedSettlementExists(ctx, db, "exchange", id)
}

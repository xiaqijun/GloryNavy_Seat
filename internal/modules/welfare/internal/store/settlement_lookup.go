package store

import "context"

// Keep the same active-first, completed-second priority as MemberBatches.
// Legacy per-item runs have no shared title and must not suppress single orders.
const mergedSettlementItem = `coalesce(b.settlement_reference,'') <> ''
 AND b.state <> 'failed'
 AND (i.state='completed' OR (b.state<>'completed' AND
      (i.state IN ('pending','processing') OR (i.state='failed' AND i.attempts<3))))`

func MergedSettlementExists(ctx context.Context, db DB, source string, id int64) (bool, error) {
	var found bool
	err := db.QueryRow(ctx, `SELECT EXISTS (
		SELECT 1 FROM welfare_contract_settlement_items i
		JOIN welfare_contract_settlement_batches b ON b.id=i.batch_id
		WHERE i.source=$1 AND i.source_id=$2 AND `+mergedSettlementItem+`)`, source, id).Scan(&found)
	return found, err
}

// Match pairs, never the product of a source list and an ID list. Select the
// batches first so the response includes all their items, even across pages.
func ResolveSettlementBatches(ctx context.Context, db DB, wanted []SettlementSelection, ref string) ([]SettlementBatch, error) {
	const headers = "SELECT " + settlementBatchColumns + " FROM welfare_contract_settlement_batches"
	if ref != "" {
		return querySettlementBatches(ctx, db, headers+` b WHERE b.settlement_reference=$1 OR EXISTS (
			SELECT 1 FROM welfare_contract_settlement_reference_repairs r
			WHERE r.batch_id=b.id AND r.replacement_reference=b.settlement_reference AND r.previous_reference=$1
		) ORDER BY b.id DESC`, ref)
	}
	sources, ids := settlementKeys(wanted)
	return querySettlementBatches(ctx, db, headers+` WHERE id IN (
		SELECT DISTINCT ON (i.source,i.source_id) b.id
		`+mergedSourceQuery+`
		ORDER BY i.source,i.source_id,(i.state='completed'),b.id DESC
	) ORDER BY id DESC`, sources, ids)
}

const settlementSourceJoin = ` FROM unnest($1::text[], $2::bigint[]) AS wanted(source,source_id)
	JOIN welfare_contract_settlement_items i USING (source,source_id)
	JOIN welfare_contract_settlement_batches b ON b.id=i.batch_id`

const mergedSourceQuery = settlementSourceJoin + " WHERE " + mergedSettlementItem

func settlementKeys(wanted []SettlementSelection) ([]string, []int64) {
	sources, ids := make([]string, len(wanted)), make([]int64, len(wanted))
	for n, item := range wanted {
		sources[n], ids[n] = item.Source, item.SourceID
	}
	return sources, ids
}

// Presence means any historical membership (the ReversionBatchExists guard).
// The value separately indicates whether a merged batch blocks individual delivery.
func MergedSettlementSources(ctx context.Context, db DB, wanted []SettlementSelection) (map[SettlementSelection]bool, error) {
	sources, ids := settlementKeys(wanted)
	rows, err := db.Query(ctx, "SELECT i.source,i.source_id,bool_or("+mergedSettlementItem+")"+
		settlementSourceJoin+" GROUP BY i.source,i.source_id", sources, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[SettlementSelection]bool)
	for rows.Next() {
		var item SettlementSelection
		var merged bool
		if err := rows.Scan(&item.Source, &item.SourceID, &merged); err != nil {
			return nil, err
		}
		out[item] = merged
	}
	return out, rows.Err()
}

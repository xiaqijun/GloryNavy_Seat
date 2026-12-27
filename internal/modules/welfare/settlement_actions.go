package welfare

import (
	"context"
	"slices"

	"glorynavy.local/seat/internal/modules/welfare/internal/store"
	"glorynavy.local/seat/internal/platform/reviewqueue"
)

// RestrictMergedActions receives only authorized items. Check the whole page
// once and never disclose the batch, its other items or its administrator.
func (s *Service) RestrictMergedActions(ctx context.Context, items []reviewqueue.Item) error {
	var wanted []store.SettlementSelection
	for _, item := range items {
		if item.State == "cancel_requested" && (item.Source == "exchange" || item.Source == "welfare") && len(item.Actions) > 0 {
			wanted = append(wanted, store.SettlementSelection{Source: item.Source, SourceID: item.ID})
		}
	}
	if len(wanted) == 0 {
		return nil
	}
	merged, err := store.MergedSettlementSources(ctx, s.Pool, wanted)
	if err != nil {
		return err
	}
	for n := range items {
		item := &items[n]
		if item.State != "cancel_requested" || !merged[store.SettlementSelection{Source: item.Source, SourceID: item.ID}] {
			continue
		}
		// A dual-read comparison may still hold the original action slice.
		item.Actions = slices.DeleteFunc(slices.Clone(item.Actions), func(a string) bool {
			return (item.Source == "welfare" && a == "approve_cancel") || (item.Source == "exchange" && a == "cancelled")
		})
	}
	return nil
}

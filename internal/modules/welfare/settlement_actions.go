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
		cancel := item.State == "cancel_requested" && (item.Source == "exchange" || item.Source == "welfare") && len(item.Actions) > 0
		welfare := item.Source == "welfare" && (slices.Contains(item.Actions, "revert_approval") || slices.Contains(item.Actions, "handoff"))
		if cancel || welfare {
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
		blocked, member := merged[store.SettlementSelection{Source: item.Source, SourceID: item.ID}]
		if !member {
			continue
		}
		item.Actions = slices.DeleteFunc(slices.Clone(item.Actions), func(a string) bool {
			if item.Source == "welfare" {
				return a == "revert_approval" || blocked && (a == "approve_cancel" || a == "handoff")
			}
			return blocked && item.Source == "exchange" && a == "cancelled"
		})
	}
	return nil
}

package fittings

import (
	"context"
	"encoding/json"
	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/fittings/internal/store"
)

func (s *Service) MergeAccountTx(ctx context.Context, tx pgx.Tx, source, target string, apply bool) (json.RawMessage, error) {
	// Persist recovery before computing the preview fingerprint. A fresh
	// in-flight save still prevents both preview and explicit confirmation.
	if err := store.ResolveInterruptedSends(ctx, tx, source, target); err != nil {
		return nil, err
	}
	return store.MergeAccount(ctx, tx, source, target, apply)
}

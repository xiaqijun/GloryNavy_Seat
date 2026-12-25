package welfare

import (
	"net/http"
	"net/url"
	"strconv"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
)

func memberRequestOptions(query string) (before int64, summary bool, err error) {
	values, err := url.ParseQuery(query)
	if err != nil {
		return 0, false, ErrInvalid
	}
	for key, args := range values {
		if len(args) != 1 {
			return 0, false, ErrInvalid
		}
		switch key {
		case "before":
			if raw := args[0]; raw != "" {
				before = number(raw)
				if before == 0 || strconv.FormatInt(before, 10) != raw {
					return 0, false, ErrInvalid
				}
			}
		case "summary":
			if args[0] != "1" {
				return 0, false, ErrInvalid
			}
			summary = true
		default:
			return 0, false, ErrInvalid
		}
	}
	return before, summary, nil
}

func (h Handler) requests(w http.ResponseWriter, r *http.Request) {
	actor := h.User(r)
	before, summary, err := memberRequestOptions(r.URL.RawQuery)
	if !validUUID(actor) || err != nil {
		respond(w, r, nil, ErrInvalid)
		return
	}
	ctx := r.Context()
	// A review reversal or delivery may commit while this page is being built.
	// Read the case, its events and batch links at the same point in time.
	tx, err := h.Service.Pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		respond(w, r, nil, err)
		return
	}
	defer tx.Rollback(ctx)
	cases, err := store.MemberCases(ctx, tx, actor, before)
	if err != nil {
		respond(w, r, nil, err)
		return
	}
	next := ""
	if len(cases) > 50 {
		cases = cases[:50]
		next = strconv.FormatInt(cases[len(cases)-1].ID, 10)
	}
	ids := make([]int64, len(cases))
	for i, c := range cases {
		ids[i] = c.ID
	}
	events := store.MemberEvents
	if summary {
		events = store.MemberCancellations
	}
	history, err := events(ctx, tx, actor, ids)
	if err != nil {
		respond(w, r, nil, err)
		return
	}
	batches := []store.MemberBatch{}
	if before == 0 {
		batches, err = store.MemberBatches(ctx, tx, actor)
		if err != nil {
			respond(w, r, nil, err)
			return
		}
	}
	if err = tx.Commit(ctx); err != nil {
		respond(w, r, nil, err)
		return
	}
	respond(w, r, map[string]any{"items": h.Service.presentCases(ctx, cases), "history": history, "batches": batches, "next_cursor": next}, nil)
}

package welfare

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"glorynavy.local/seat/internal/modules/welfare/internal/store"
	"strings"
)

var ErrSettlement = errors.New("contract settlement unavailable")
var ErrSettlementGroup = errors.New("batch settlement requires one account group")

type SettlementInput struct {
	RequestKey string                `json:"request_key"`
	Note       string                `json:"note"`
	Items      []SettlementInputItem `json:"items"`
}

type SettlementInputItem struct {
	Source string `json:"source"`
	ID     int64  `json:"id,string"`
}

type SettlementBatchView struct {
	Batch          store.SettlementBatch     `json:"batch"`
	Items          []store.SettlementItem    `json:"items"`
	DuplicateCheck *SettlementDuplicateCheck `json:"duplicate_check,omitempty"`
}

// Never pair the frozen recipient ID with a replacement main's name.
func (s *Service) settlementBatchForRead(ctx context.Context, b store.SettlementBatch) (store.SettlementBatch, error) {
	if err := s.decorateSettlementItems(ctx, &b); err != nil {
		return b, err
	}
	if b.SettlementReference == "" || b.AccountID == "" {
		return b, nil
	}
	pinned := frozenSettlementRecipient(b)
	recipients, err := s.settlementRecipients(ctx, b)
	b.RecipientNames = nil
	if errors.Is(err, ErrSettlementUnsupported) {
		// The creation snapshot does not authorize delivery to a former main.
		b.RecipientIDs = raw([]int64{})
		return b, nil
	}
	if err != nil {
		return b, err
	}
	b.RecipientIDs = raw(recipients)
	if pinned != 0 && s.Characters != nil {
		rows, err := s.Characters(ctx, b.AccountID)
		if err != nil {
			return b, err
		}
		for _, row := range rows {
			if row.ID == pinned && (row.AccountID == "" || row.AccountID == b.AccountID) && strings.TrimSpace(row.Name) != "" {
				b.RecipientNames = raw([]string{row.Name})
				break
			}
		}
		return b, nil
	}
	if s.MainCharacterName == nil || s.MainCharacterID == nil {
		return b, nil
	}
	name, err := s.MainCharacterName(ctx, b.AccountID)
	if err != nil {
		return b, err
	}
	// ID and name come from distinct account reads. A main change between
	// them invalidates the projection, but never a verified contract.
	current, err := s.MainCharacterID(ctx, b.AccountID)
	if err != nil {
		return b, err
	}
	if current != recipients[0] {
		if pinned == 0 {
			b.RecipientIDs = raw([]int64{})
		}
	} else if strings.TrimSpace(name) != "" {
		b.RecipientNames = raw([]string{name})
	}
	return b, nil
}

// decorateSettlementItems adds localized SDE names to the API projection.
// The persisted snapshot and contract matching continue to use type IDs, so a
// name lookup failure must not make an otherwise valid settlement unreadable.
func (s *Service) decorateSettlementItems(ctx context.Context, b *store.SettlementBatch) error {
	if s.Names == nil || len(b.Items) == 0 {
		return nil
	}
	var items []SettlementItemSummary
	if err := json.Unmarshal(b.Items, &items); err != nil {
		return err
	}
	ids := make([]int64, 0, len(items))
	seen := make(map[int64]bool, len(items))
	missing := false
	for _, item := range items {
		if item.Name == "" {
			missing = true
		}
		if item.TypeID > 0 && !seen[item.TypeID] {
			ids = append(ids, item.TypeID)
			seen[item.TypeID] = true
		}
	}
	if !missing || len(ids) == 0 {
		return nil
	}
	names, err := s.Names.TypeNames(ctx, ids)
	if err != nil {
		return nil
	}
	changed := false
	for i := range items {
		if name := names[items[i].TypeID].Name; name != "" {
			items[i].Name = name
			changed = true
		}
	}
	if !changed {
		return nil
	}
	encoded, err := json.Marshal(items)
	if err != nil {
		return err
	}
	b.Items = encoded
	return nil
}

// freezeSettlementItemNames resolves only the items that do not already carry
// a name in their source reward snapshot. The resulting names are persisted in
// the aggregate snapshot, so normal detail reads do not need an SDE lookup.
func (s *Service) freezeSettlementItemNames(ctx context.Context, reward *SettlementReward) {
	if s.Names == nil || reward == nil {
		return
	}
	ids := make([]int64, 0, len(reward.Items))
	seen := make(map[int64]bool, len(reward.Items))
	for _, item := range reward.Items {
		if item.TypeID > 0 && item.Name == "" && !seen[item.TypeID] {
			ids = append(ids, item.TypeID)
			seen[item.TypeID] = true
		}
	}
	if len(ids) == 0 {
		return
	}
	names, err := s.Names.TypeNames(ctx, ids)
	if err != nil {
		return
	}
	for i := range reward.Items {
		if reward.Items[i].Name == "" {
			reward.Items[i].Name = names[reward.Items[i].TypeID].Name
		}
	}
}

func (s *Service) CreateSettlementBatch(ctx context.Context, actor string, input SettlementInput) (SettlementBatchView, error) {
	var out SettlementBatchView
	if e := s.admin(ctx, actor); e != nil {
		return out, e
	}
	if !validUUID(actor) || !validUUID(input.RequestKey) || len(input.Items) == 0 || len(input.Items) > 100 || len([]rune(input.Note)) > 500 || strings.ContainsAny(input.Note, "\r\n") {
		return out, ErrInvalid
	}
	selection := make([]store.SettlementSelection, 0, len(input.Items))
	welfareVersions := make(map[int64]int64)
	seen := map[string]bool{}
	accountGroup := ""
	for _, item := range input.Items {
		if (item.Source != "welfare" && item.Source != "exchange") || item.ID <= 0 {
			return out, ErrInvalid
		}
		key := fmt.Sprintf("%s:%d", item.Source, item.ID)
		if seen[key] {
			return out, ErrInvalid
		}
		seen[key] = true
		if item.Source == "exchange" && s.ExchangeDelivery == nil {
			return out, ErrSettlement
		}
		var account string
		if item.Source == "welfare" {
			caseRow, checkErr := store.Read(ctx, s.Pool, item.ID)
			if checkErr != nil {
				return out, checkErr
			}
			if caseRow.State != "approved" && caseRow.State != "executing" && caseRow.State != "cancel_requested" {
				return out, ErrConflict
			}
			welfareVersions[item.ID] = caseRow.Version
			account = caseRow.AccountID
		} else if s.ExchangeSettlementEligible != nil {
			if checkErr := s.ExchangeSettlementEligible(ctx, item.ID); checkErr != nil {
				return out, checkErr
			}
			if s.ExchangeSettlementAccount == nil {
				return out, ErrSettlement
			}
			var checkErr error
			account, checkErr = s.ExchangeSettlementAccount(ctx, item.ID)
			if checkErr != nil {
				return out, checkErr
			}
		}
		if account == "" {
			return out, ErrSettlement
		}
		if strings.EqualFold(account, actor) {
			return out, pgx.ErrNoRows
		}
		if accountGroup == "" {
			accountGroup = account
		} else if accountGroup != account {
			return out, ErrSettlementGroup
		}
		selection = append(selection, store.SettlementSelection{Source: item.Source, SourceID: item.ID})
	}
	// Freeze one aggregate contract projection at batch creation. This makes the
	// copied contract deterministic even if a reward catalog or case later
	// changes, and gives the administrator one reference to put in-game.
	summaryAccount, summary, e := s.settlementSummary(ctx, input.Items)
	if e != nil {
		return out, e
	}
	if summaryAccount != accountGroup {
		return out, ErrSettlementGroup
	}
	s.freezeSettlementItemNames(ctx, &summary)
	itemsJSON, e := json.Marshal(summary.Items)
	if e != nil {
		return out, e
	}
	recipientsJSON, e := json.Marshal(summary.RecipientIDs)
	if e != nil {
		return out, e
	}
	// Replays return the original batch and never enqueue a second settlement.
	if existing, e := store.SettlementBatchByRequestKey(ctx, s.Pool, actor, input.RequestKey); e == nil {
		return s.settlementView(ctx, actor, existing)
	} else if !errors.Is(e, pgx.ErrNoRows) {
		return out, e
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return out, e
	}
	defer tx.Rollback(context.Background())
	// Serialize preparation with member withdrawal before publishing a batch.
	for _, item := range input.Items {
		if item.Source != "exchange" {
			continue
		}
		if s.ExchangeSettlementStartTx == nil {
			return out, ErrSettlement
		}
		if e = s.ExchangeSettlementStartTx(ctx, tx, actor, accountGroup, item.ID); e != nil {
			return out, e
		}
	}
	if len(welfareVersions) > 0 {
		// The summary above was prepared outside the transaction. Serialize with
		// approval changes and reject it if any included case changed meanwhile.
		if e = store.Lock(ctx, tx); e != nil {
			return out, e
		}
		for id, version := range welfareVersions {
			current, readErr := store.Read(ctx, tx, id)
			if readErr != nil {
				return out, readErr
			}
			if current.Version != version || current.AccountID != accountGroup || (current.State != "approved" && current.State != "executing" && current.State != "cancel_requested") {
				return out, ErrConflict
			}
			var detail Detail
			if json.Unmarshal(current.Detail, &detail) != nil || sourceHasDelivery(detail) {
				return out, ErrConflict
			}
			if err := s.checkSinglePaymentCache(ctx, tx, current, detail.CharacterID); err != nil {
				return out, err
			}
		}
	}
	reference, e := settlementReference(ctx, tx)
	if e != nil {
		return out, e
	}
	b, e := store.CreateSettlementBatch(ctx, tx, actor, input.RequestKey, input.Note, summaryAccount, reference, summary.ISKMinor, itemsJSON, recipientsJSON, selection)
	if e != nil {
		var constraint *pgconn.PgError
		if errors.As(e, &constraint) && constraint.Code == "23505" {
			return out, ErrConflict
		}
		return out, e
	}
	if e = tx.Commit(ctx); e != nil {
		return out, e
	}
	// Starting delivery changes the exchange receipt even if the order keeps
	// its version. Welfare membership is checked live and has no case change.
	if s.AfterSettlementChange != nil {
		var started []SettlementInputItem
		for _, item := range input.Items {
			if item.Source == "exchange" {
				started = append(started, item)
			}
		}
		if len(started) != 0 {
			s.AfterSettlementChange(ctx, started)
		}
	}
	return s.settlementView(ctx, actor, b)
}

// SettlementBatchSummary adds the account nickname to the authorized list
// without changing the stored batch or the names used for contract delivery.
type SettlementBatchSummary struct {
	store.SettlementBatch
	Applicant string `json:"applicant"`
}

func (s *Service) SettlementBatches(ctx context.Context, actor string) ([]SettlementBatchSummary, error) {
	if e := s.admin(ctx, actor); e != nil {
		return nil, e
	}
	batches, err := store.ListSettlementBatches(ctx, s.Pool, 100)
	if err != nil {
		return nil, err
	}
	return s.settlementSummaries(ctx, batches), nil
}

func (s *Service) settlementSummaries(ctx context.Context, batches []store.SettlementBatch) []SettlementBatchSummary {
	out := make([]SettlementBatchSummary, len(batches))
	ids := make([]string, 0, len(batches))
	seen := make(map[string]bool, len(batches))
	for i, batch := range batches {
		out[i].SettlementBatch = batch
		if id := batch.AccountID; id != "" && !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	if s.AccountNicknames == nil || len(ids) == 0 {
		return out
	}
	names, err := s.AccountNicknames(ctx, ids)
	if err != nil {
		return out
	}
	for i := range out {
		out[i].Applicant = strings.TrimSpace(names[out[i].AccountID])
	}
	return out
}

func (s *Service) SettlementBatch(ctx context.Context, actor string, id int64) (SettlementBatchView, error) {
	if e := s.admin(ctx, actor); e != nil {
		return SettlementBatchView{}, e
	}
	b, e := store.SettlementBatchByID(ctx, s.Pool, id)
	if e != nil {
		return SettlementBatchView{}, e
	}
	return s.settlementView(ctx, actor, b)
}

func (s *Service) settlementView(ctx context.Context, actor string, b store.SettlementBatch) (SettlementBatchView, error) {
	items, err := store.SettlementItems(ctx, s.Pool, b.ID)
	if err != nil {
		return SettlementBatchView{}, err
	}
	b.DeliveryStatus, b.ContractCheck = store.SettlementProgress(b.TotalCount, items)
	b.Entries = items
	original := b.RecipientIDs
	pinned := frozenSettlementRecipient(b)
	b, err = s.settlementBatchForRead(ctx, b)
	if err != nil {
		return SettlementBatchView{}, err
	}
	var check *SettlementDuplicateCheck
	if b.AccountID != "" && strings.EqualFold(actor, b.AccountID) {
		// Administrators may read their own history, not prepare a payment
		// to themselves or run the handoff-only contract candidate lookup.
		if pinned == 0 {
			b.RecipientIDs, b.RecipientNames = raw([]int64{}), nil
		}
	} else {
		check = s.settlementDuplicateCheck(ctx, b, original, items)
	}
	b.Entries = nil // Detail already returns the rows in items.
	return SettlementBatchView{Batch: b, Items: items, DuplicateCheck: check}, nil
}

func (s *Service) RetrySettlementBatch(ctx context.Context, actor string, id int64) error {
	if e := s.admin(ctx, actor); e != nil {
		return e
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	state, err := store.LockSettlementState(ctx, tx, id)
	if err != nil || state == "completed" {
		return err
	}
	b, err := store.SettlementBatchByID(ctx, tx, id)
	if err != nil {
		return err
	}
	if b.AccountID != "" && strings.EqualFold(actor, b.AccountID) {
		return pgx.ErrNoRows
	}
	if b.AccountID == "" {
		if b.SettlementReference != "" {
			return ErrConflict
		}
		if err := s.checkLegacyRetryOwners(ctx, tx, actor, id); err != nil {
			return err
		}
	}
	retried, err := store.RetrySettlementBatch(ctx, tx, id)
	if err != nil {
		return err
	}
	if !retried {
		return ErrConflict
	}
	return tx.Commit(ctx)
}

// Legacy batches can contain several owners. Inspect only the rows the
// locked retry will reschedule, never completed or exhausted deliveries.
func (s *Service) checkLegacyRetryOwners(ctx context.Context, tx pgx.Tx, actor string, id int64) error {
	items, err := store.SettlementItems(ctx, tx, id)
	if err != nil {
		return err
	}
	for _, item := range items {
		if item.State != "failed" || item.Attempts >= 3 {
			continue
		}
		var owner string
		switch item.Source {
		case "welfare":
			row, err := store.Read(ctx, tx, item.SourceID)
			if err != nil {
				return err
			}
			owner = row.AccountID
		case "exchange":
			if s.ExchangeSettlementAccount == nil {
				return ErrSettlement
			}
			owner, err = s.ExchangeSettlementAccount(ctx, item.SourceID)
			if err != nil {
				return err
			}
		default:
			return ErrConflict
		}
		if owner == "" || strings.EqualFold(owner, actor) {
			return pgx.ErrNoRows
		}
	}
	return nil
}

// ProcessSettlementBatch keeps the original per-item verifiers for batches
// without a merged reference. An interrupted scan can resume after its lease.
func (s *Service) ProcessSettlementBatch(ctx context.Context, id int64) error {
	b, e := store.SettlementBatchByID(ctx, s.Pool, id)
	if e != nil {
		return e
	}
	if b.State == "completed" || b.State == "failed" {
		return nil
	}
	version, e := store.ClaimSettlementBatch(ctx, s.Pool, id)
	if e != nil || version == 0 {
		return e
	}
	if version != b.Version+1 {
		return ErrConflict
	}
	b.Version = version
	items, e := store.SettlementItems(ctx, s.Pool, id)
	if e != nil {
		return e
	}
	if handled, aggregateErr := s.processAggregateSettlement(ctx, b, items); handled {
		return aggregateErr
	}
	for _, candidate := range items {
		if candidate.State == "completed" || (candidate.State == "failed" && candidate.Attempts >= 3) {
			continue
		}
		item, ok, e := store.ClaimSettlementItem(ctx, s.Pool, candidate.ID, id, version)
		if e != nil {
			return e
		}
		if !ok {
			continue
		}
		var checkErr error
		complete := false
		switch item.Source {
		case "welfare":
			checkErr = s.CheckDelivery(ctx, item.SourceID)
			if checkErr == nil {
				var row Case
				row, checkErr = store.Read(ctx, s.Pool, item.SourceID)
				complete = checkErr == nil && row.State == "completed"
			}
		case "exchange":
			if s.ExchangeDelivery == nil || s.ExchangeSettlementComplete == nil {
				checkErr = ErrSettlement
			} else {
				checkErr = s.ExchangeDelivery(ctx, item.SourceID)
				if checkErr == nil {
					complete, checkErr = s.ExchangeSettlementComplete(ctx, item.SourceID)
				}
			}
		}
		state, detail := "pending", "合同尚未完成，等待下一轮核验"
		if checkErr != nil {
			state, detail = "failed", checkErr.Error()
		} else if complete {
			state, detail = "completed", ""
		}
		if e = store.FinishSettlementItem(ctx, s.Pool, item, version, state, detail); e != nil {
			return e
		}
	}
	return store.RefreshClaimedSettlementBatch(ctx, s.Pool, id, version)
}

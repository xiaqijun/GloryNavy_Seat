package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"glorynavy.local/seat/internal/platform/reviewqueue"
	"strconv"
	"strings"
	"time"
)

var ErrUnavailable = errors.New("approval index unavailable")

type Scope struct {
	Source string `json:"source"`
	All    bool   `json:"all,omitempty"`
	// Empty identifies sources without a corporation; SQL compares it with ''.
	// Omitting it produces NULL and rejects even an authorized binding match.
	Corporation      string    `json:"corporation"`
	Accounts         []string  `json:"accounts,omitempty"`
	RestrictAccounts bool      `json:"restrict_accounts,omitempty"`
	Bindings         []Binding `json:"bindings,omitempty"`
	RestrictBindings bool      `json:"restrict_bindings,omitempty"`
	Kinds            []string  `json:"kinds,omitempty"`
	RestrictKinds    bool      `json:"restrict_kinds,omitempty"`
}

type Binding struct {
	Account   string `json:"account"`
	Recipient string `json:"recipient"`
}

type Index struct{ Pool *pgxpool.Pool }

func (s Index) UpsertItem(ctx context.Context, item reviewqueue.Item) error {
	if s.Pool == nil {
		return ErrUnavailable
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Serialize publication with any other server. A scan that started
	// before this write cannot know whether an absent item is a deletion.
	_, err = tx.Exec(ctx, `INSERT INTO approval_projection_runs(source,state)
		VALUES($1,'stale') ON CONFLICT(source) DO UPDATE SET state='stale'
		WHERE approval_projection_runs.state='running'`, item.Source)
	if err != nil {
		return err
	}
	if err = upsert(ctx, tx, item); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// ReplaceSource installs an already materialized set. For a live scan, mark
// the source before reading the snapshot and pass that token to PublishSource.
func (s Index) ReplaceSource(ctx context.Context, source string, items []reviewqueue.Item) error {
	started, err := s.MarkSource(ctx, source)
	if err != nil {
		return err
	}
	if err = s.PublishSource(ctx, source, started, items); err != nil {
		_ = s.FailSource(ctx, source, started, err.Error())
	}
	return err
}

func (s Index) PublishSource(ctx context.Context, source string, started time.Time, items []reviewqueue.Item) error {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Claim this exact scan before touching any rows. The update and the
	// new contents are committed together, including the empty-set case.
	tag, err := tx.Exec(ctx, `UPDATE approval_projection_runs SET state='fresh',
		last_completed_at=clock_timestamp(),last_error='',item_count=$3
		WHERE source=$1 AND state='running' AND last_started_at=$2`, source, started, len(items))
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errors.New("approval snapshot superseded")
	}
	ids := make([]int64, 0, len(items))
	for _, item := range items {
		if item.Source != "" && item.Source != source {
			return errors.New("approval snapshot source mismatch")
		}
		item.Source = source
		if err = upsert(ctx, tx, item); err != nil {
			return err
		}
		ids = append(ids, item.ID)
	}
	// Keep the existing row for upsert's version check. Only remove IDs
	// explicitly absent from this complete, still-current snapshot.
	if _, err = tx.Exec(ctx, `DELETE FROM approval_items i WHERE i.source=$1 AND NOT EXISTS
		(SELECT FROM unnest($2::bigint[]) AS kept(id) WHERE kept.id=i.source_id)`, source, ids); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func upsert(ctx context.Context, db DBTX, item reviewqueue.Item) error {
	if item.ID <= 0 || item.Source == "" || item.Account == "" || item.Time.IsZero() {
		return fmt.Errorf("invalid approval projection %s/%d", item.Source, item.ID)
	}
	var corporation any
	if item.Corporation != "" {
		id, err := strconv.ParseInt(item.Corporation, 10, 64)
		if err != nil || id <= 0 {
			return fmt.Errorf("invalid approval corporation %q", item.Corporation)
		}
		corporation = id
	}
	payload := item.Payload
	if len(payload) == 0 {
		payload = json.RawMessage(`{}`)
	}
	actionsValue := item.Actions
	if actionsValue == nil {
		actionsValue = []string{}
	}
	actions, _ := json.Marshal(actionsValue)
	processedByValue := item.ProcessedBy
	if processedByValue == nil {
		processedByValue = []string{}
	}
	processedBy, _ := json.Marshal(processedByValue)
	_, err := db.Exec(ctx, `INSERT INTO approval_items
		(source,source_id,source_version,account_id,processed_by,history,corporation_id,kind,bucket,state,status,applicant,recipient,title,reference,amount_minor,unit,occurred_at,payload,actions,action)
		VALUES($1,$2,$3,$4::uuid,$5::jsonb,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
		ON CONFLICT(source,source_id) DO UPDATE SET
		 source_version=EXCLUDED.source_version, account_id=EXCLUDED.account_id, processed_by=EXCLUDED.processed_by, history=EXCLUDED.history, corporation_id=EXCLUDED.corporation_id,
		 kind=EXCLUDED.kind, bucket=EXCLUDED.bucket, state=EXCLUDED.state, status=EXCLUDED.status,
		 applicant=EXCLUDED.applicant, recipient=EXCLUDED.recipient, title=EXCLUDED.title, reference=EXCLUDED.reference,
		 amount_minor=EXCLUDED.amount_minor, unit=EXCLUDED.unit, occurred_at=EXCLUDED.occurred_at,
		 payload=EXCLUDED.payload, actions=EXCLUDED.actions, action=EXCLUDED.action, projection_state='fresh', projection_error='', projected_at=now()
		WHERE approval_items.source_version <= EXCLUDED.source_version`,
		item.Source, item.ID, item.Version, item.Account, processedBy, item.History, corporation, item.Kind, bucket(item), item.State, item.Status,
		item.Applicant, item.Recipient, item.Title, item.Reference, item.Amount, item.Unit, item.Time, payload, actions, item.Action)
	return err
}

func bucket(item reviewqueue.Item) string {
	// Disbursement and repayment stay in lending. Only submitted corporation
	// loans need a decision here while prior decisions remain in history.
	if item.Source == "loan" {
		if item.State == "submitted" {
			return "pending"
		}
		return "history"
	}
	if item.State == "cancel_requested" || item.State == "submitted" || item.State == "external" {
		return "pending"
	}
	if item.State == "reversed" {
		return "history"
	}
	if item.Status == "information" || item.State == "information" {
		return "information"
	}
	if item.Status == "awaiting_acceptance" {
		return "history"
	}
	if item.State == "fulfilled" || item.State == "cancelled" || item.State == "rejected" || item.State == "settled" || item.State == "completed" {
		return "history"
	}
	if item.Status == "mismatch" || item.Status == "multiple_contracts" || item.Status == "issuer_unverified" || item.Status == "contract_claimed" || item.Status == "contract_unavailable" || item.Status == "evidence_unavailable" || item.Status == "snapshot_required" {
		return "exceptions"
	}
	return "fulfillment"
}

type Result struct {
	Items       []reviewqueue.Item
	Counts      map[string]int64
	Next        reviewqueue.Position
	HasNext     bool
	Unavailable []string
}

// The same predicate gates detail, rows and all badge counts. Recipient IDs
// are authorization data even when the search label is a character name.
const authorizedItem = `EXISTS (
	SELECT 1 FROM jsonb_array_elements($1::jsonb) scope
	WHERE scope->>'source'=i.source
	AND (scope->>'all'='true' OR scope->>'corporation'=coalesce(i.corporation_id::text,''))
	AND (coalesce(scope->>'restrict_accounts','false') <> 'true' OR scope->'accounts' ? i.account_id::text)
	AND (coalesce(scope->>'restrict_kinds','false') <> 'true' OR scope->'kinds' ? i.kind)
	AND (coalesce(scope->>'restrict_bindings','false') <> 'true' OR EXISTS (
		SELECT 1 FROM jsonb_array_elements(coalesce(scope->'bindings','[]'::jsonb)) binding
		WHERE binding->>'account'=i.account_id::text AND binding->>'recipient'=i.recipient
	))
)`

// Get reads one already-projected item without calculating queue counts. It is
// used by the detail path when a source does not need private enrichment.
// The scope predicate is the same object/account boundary as List, so the
// central projection never becomes a second authorization store.
func (s Index) Get(ctx context.Context, scopes []Scope, _ string, source string, id int64) (reviewqueue.Item, error) {
	if s.Pool == nil {
		return reviewqueue.Item{}, ErrUnavailable
	}
	if len(scopes) == 0 || source == "" || id <= 0 {
		return reviewqueue.Item{}, pgx.ErrNoRows
	}
	scopeJSON, err := json.Marshal(scopes)
	if err != nil {
		return reviewqueue.Item{}, err
	}
	var item reviewqueue.Item
	var processedBy, actions []byte
	err = s.Pool.QueryRow(ctx, `SELECT coalesce(i.source,''),coalesce(i.source_id,0),coalesce(i.source_version,0),coalesce(i.account_id::text,''),coalesce(i.processed_by,'[]'::jsonb),coalesce(i.history,false),coalesce(i.corporation_id::text,''),coalesce(i.kind,''),coalesce(i.state,''),coalesce(i.status,''),coalesce(i.applicant,''),coalesce(i.recipient,''),coalesce(i.title,''),coalesce(i.reference,''),coalesce(i.amount_minor,0),coalesce(i.unit,''),coalesce(i.occurred_at,'epoch'::timestamptz),coalesce(i.payload,'{}'::jsonb),coalesce(i.actions,'[]'::jsonb),coalesce(i.action,'')
		FROM approval_items i
		WHERE i.source=$2 AND i.source_id=$3 AND `+authorizedItem, scopeJSON, source, id).Scan(
		&item.Source, &item.ID, &item.Version, &item.Account, &processedBy, &item.History, &item.Corporation, &item.Kind, &item.State, &item.Status, &item.Applicant, &item.Recipient, &item.Title, &item.Reference, &item.Amount, &item.Unit, &item.Time, &item.Payload, &actions, &item.Action,
	)
	if err != nil {
		return reviewqueue.Item{}, err
	}
	_ = json.Unmarshal(processedBy, &item.ProcessedBy)
	_ = json.Unmarshal(actions, &item.Actions)
	return item, nil
}

func (s Index) List(ctx context.Context, scopes []Scope, actor string, f reviewqueue.Filter, position reviewqueue.Position, limit int) (Result, error) {
	if s.Pool == nil {
		return Result{}, ErrUnavailable
	}
	if len(scopes) == 0 {
		return Result{Items: []reviewqueue.Item{}, Counts: emptyCounts()}, nil
	}
	scopeJSON, err := json.Marshal(scopes)
	if err != nil {
		return Result{}, err
	}
	direction, comparison, order := "ASC", ">", "occurred_at ASC, source ASC, source_id ASC"
	if f.Sort == "time_desc" || (f.Sort == "" && f.View == "history") {
		direction, comparison, order = "DESC", "<", "occurred_at DESC, source DESC, source_id DESC"
	}
	if f.Sort == "id_asc" || f.Sort == "id_desc" {
		if f.Sort == "id_desc" {
			direction, comparison = "DESC", "<"
		}
		order = "source_id " + direction + ", source " + direction
	}
	args := []any{scopeJSON, actor, f.Kind, f.Corporation, f.Account, f.Search, f.Status, f.From, f.Until, f.Mine, f.View}
	where := authorizedItem + `
		AND ($3='' OR i.kind=$3 OR ($3='growth' AND starts_with(i.kind,'growth_')) OR ($3='activity' AND starts_with(i.kind,'activity_')))
		AND ($4='' OR i.corporation_id::text=$4)
		AND ($5='' OR i.account_id::text=$5)
		AND ($6='' OR strpos(lower(concat(i.source_id,' ',i.reference,' ',
			CASE WHEN i.source='exchange' THEN coalesce(i.payload->>'recipient_name',i.recipient) ELSE i.recipient END,
			' ',i.title)),lower($6))>0)
		AND ($7='' OR i.state=$7 OR i.status=$7)
		AND ($8='' OR i.occurred_at >= $8::timestamptz)
		AND ($9='' OR i.occurred_at < $9::timestamptz)
		AND (NOT $10 OR i.processed_by ? $2)`
	// The source contract counts every bucket after the common filters. The
	// selected view is a page-only predicate, so switching tabs never changes
	// the badge counts shown by the approval center.
	pageFilter := `(($11='history' AND i.history) OR ($11<>'history' AND i.bucket=$11 AND i.account_id::text<>$2))`
	if f.ID > 0 {
		pageFilter = fmt.Sprintf("($%d::bigint>0 AND i.source_id=$%d)", len(args)+1, len(args)+1)
		args = append(args, f.ID)
	}
	cursor := "TRUE"
	var cursorTimeArg, cursorIDArg int
	if !position.Time.IsZero() {
		if f.Sort == "id_asc" || f.Sort == "id_desc" {
			cursorIDArg = len(args) + 1
			args = append(args, position.ID)
			cursor = fmt.Sprintf("(i.source_id,i.source) %s ($%d,$%d)", comparison, cursorIDArg, cursorIDArg+1)
			args = append(args, position.Source)
		} else {
			cursorTimeArg = len(args) + 1
			args = append(args, position.Time)
			cursorIDArg = len(args) + 1
			args = append(args, position.Source, position.ID)
			cursor = fmt.Sprintf("(i.occurred_at,i.source,i.source_id) %s ($%d::timestamptz,$%d,$%d)", comparison, cursorTimeArg, cursorIDArg, cursorIDArg+1)
		}
	} else if position.ID > 0 && (f.Sort == "id_asc" || f.Sort == "id_desc") {
		cursorIDArg = len(args) + 1
		args = append(args, position.ID)
		cursor = fmt.Sprintf("i.source_id %s $%d", comparison, cursorIDArg)
	}
	limitArg := len(args) + 1
	args = append(args, limit+1)
	rows, err := s.Pool.Query(ctx, `WITH filtered AS (SELECT i.* FROM approval_items i WHERE `+where+`), counted AS (
		SELECT jsonb_build_object('pending',count(*) FILTER (WHERE bucket='pending' AND account_id::text<>$2), 'information',count(*) FILTER (WHERE bucket='information' AND account_id::text<>$2), 'fulfillment',count(*) FILTER (WHERE bucket='fulfillment' AND account_id::text<>$2), 'exceptions',count(*) FILTER (WHERE bucket='exceptions' AND account_id::text<>$2), 'history',count(*) FILTER (WHERE history)) counts FROM filtered)
		SELECT coalesce(i.source,''),coalesce(i.source_id,0),coalesce(i.source_version,0),coalesce(i.account_id::text,''),coalesce(i.processed_by,'[]'::jsonb),coalesce(i.history,false),coalesce(i.corporation_id::text,''),coalesce(i.kind,''),coalesce(i.state,''),coalesce(i.status,''),coalesce(i.applicant,''),coalesce(i.recipient,''),coalesce(i.title,''),coalesce(i.reference,''),coalesce(i.amount_minor,0),coalesce(i.unit,''),coalesce(i.occurred_at,'epoch'::timestamptz),coalesce(i.payload,'{}'::jsonb),coalesce(i.actions,'[]'::jsonb),coalesce(i.action,''),(SELECT counts FROM counted)
		FROM (SELECT i.* FROM filtered i WHERE `+pageFilter+` AND `+cursor+` ORDER BY `+order+` LIMIT $`+strconv.Itoa(limitArg)+`) i
		RIGHT JOIN counted ON true`, args...)
	if err != nil {
		return Result{}, err
	}
	defer rows.Close()
	out := Result{Items: []reviewqueue.Item{}, Counts: emptyCounts()}
	counted := false
	for rows.Next() {
		var item reviewqueue.Item
		var processedBy, actions, counts []byte
		if err = rows.Scan(&item.Source, &item.ID, &item.Version, &item.Account, &processedBy, &item.History, &item.Corporation, &item.Kind, &item.State, &item.Status, &item.Applicant, &item.Recipient, &item.Title, &item.Reference, &item.Amount, &item.Unit, &item.Time, &item.Payload, &actions, &item.Action, &counts); err != nil {
			return Result{}, err
		}
		_ = json.Unmarshal(processedBy, &item.ProcessedBy)
		_ = json.Unmarshal(actions, &item.Actions)
		// A RIGHT JOIN on counted emits one zero-value row for an empty page;
		// consume its counts but never expose it as an approval item.
		if item.Source == "" {
			if !counted {
				_ = json.Unmarshal(counts, &out.Counts)
				counted = true
			}
			continue
		}
		if len(out.Items) < limit {
			out.Items = append(out.Items, item)
		} else {
			out.HasNext = true
		}
		if !counted {
			_ = json.Unmarshal(counts, &out.Counts)
			counted = true
		}
	}
	if err = rows.Err(); err != nil {
		return Result{}, err
	}
	if out.HasNext && len(out.Items) > 0 {
		last := out.Items[len(out.Items)-1]
		out.Next = reviewqueue.Position{Time: last.Time, Source: last.Source, ID: last.ID}
	}
	return out, nil
}

func emptyCounts() map[string]int64 {
	return map[string]int64{"pending": 0, "information": 0, "fulfillment": 0, "exceptions": 0, "history": 0}
}

// MarkSource reserves a monotonic per-source token in the database. No
// connection or transaction stays open while other modules load their rows.
func (s Index) MarkSource(ctx context.Context, source string) (time.Time, error) {
	if s.Pool == nil {
		return time.Time{}, ErrUnavailable
	}
	var started time.Time
	err := s.Pool.QueryRow(ctx, `INSERT INTO approval_projection_runs(source,state,last_started_at,last_error)
		VALUES($1,'running',clock_timestamp(),'') ON CONFLICT(source) DO UPDATE SET
		state='running',last_started_at=greatest(clock_timestamp(),approval_projection_runs.last_started_at + interval '1 microsecond'),
		last_error='' RETURNING last_started_at`, source).Scan(&started)
	return started, err
}

func (s Index) FailSource(ctx context.Context, source string, started time.Time, message string) error {
	// A cancelled scan must still mark its last good snapshot stale. Only
	// detach this bounded diagnostic write, never the actual publication.
	failureCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	_, err := s.Pool.Exec(failureCtx, `UPDATE approval_projection_runs SET state='error', last_error=$3
		WHERE source=$1 AND last_started_at=$2 AND state='running'`, source, started, strings.TrimSpace(message))
	return err
}

func (s Index) StaleSources(ctx context.Context, maxAge time.Duration) ([]string, error) {
	if s.Pool == nil {
		return nil, ErrUnavailable
	}
	rows, err := s.Pool.Query(ctx, `SELECT source FROM approval_projection_runs WHERE last_completed_at IS NULL OR last_completed_at < now()-$1::interval OR state IN ('error','stale')`, fmt.Sprintf("%f seconds", maxAge.Seconds()))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var source string
		if err = rows.Scan(&source); err != nil {
			return nil, err
		}
		out = append(out, source)
	}
	return out, rows.Err()
}

// RecordDualReadDiff persists only comparison diagnostics. It deliberately
// stores the filter and source/version coordinates, never source payloads or
// approval state, so the table can explain a mismatch without becoming a
// second business record store.
func (s Index) RecordDualReadDiff(ctx context.Context, actor, filter, reason, source string, sourceID, indexedVersion, legacyVersion int64) error {
	if s.Pool == nil {
		return ErrUnavailable
	}
	_, err := s.Pool.Exec(ctx, `INSERT INTO approval_dual_read_diffs
		(actor_id,filter,reason,source,source_id,indexed_version,legacy_version)
		VALUES($1,$2::jsonb,$3,$4,NULLIF($5,0),NULLIF($6,0),NULLIF($7,0))`,
		actor, filter, reason, source, sourceID, indexedVersion, legacyVersion)
	return err
}

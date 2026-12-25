package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

// Request keys are ordered by immutable creation time. Each source has its own
// sequence, so two different records may share both a timestamp and a numeric ID.
const (
	RequestCaseKind         = 1
	RequestContributionKind = 2
	RequestGuaranteeKind    = 3
)

type RequestKey struct {
	CreatedAt time.Time
	Kind      int
	ID        int64
}

func RequestKeys(ctx context.Context, db DBTX, user string, before *RequestKey, limit int) ([]RequestKey, error) {
	var at *time.Time
	var kind int
	var id int64
	if before != nil {
		at, kind, id = &before.CreatedAt, before.Kind, before.ID
	}
	rows, err := db.Query(ctx, `SELECT created_at,kind,id FROM (
        SELECT created_at, 1 AS kind,id FROM loan_cases WHERE borrower_account_id=$1::uuid
        UNION ALL SELECT created_at, 2,id FROM loan_contributions WHERE account_id=$1::uuid
        UNION ALL SELECT created_at, 3,id FROM loan_guarantees WHERE guarantor_account_id=$1::uuid
    ) AS mine
    WHERE $2::timestamptz IS NULL OR (created_at,kind,id)<($2::timestamptz,$3::int,$4::bigint)
    ORDER BY created_at DESC,kind DESC,id DESC LIMIT $5`, user, at, kind, id, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[RequestKey])
}

type RequestCase struct {
	Case
	UpdatedAt             time.Time `json:"updated_at"`
	BorrowerCharacterName string    `json:"borrower_character_name,omitempty"`
	SecurityGapMinor      *int64    `json:"security_gap_minor"`
	SecurityPending       bool      `json:"security_pending"`
	CollateralPending     bool      `json:"collateral_pending"`
	CommittedMinor        int64     `json:"-"`
	LegacyPending         bool      `json:"-"`
}

type RequestContribution struct {
	Contribution
	UpdatedAt time.Time `json:"updated_at"`
}

type RequestGuarantee struct {
	Guarantee
	CaseState              string    `json:"case_state"`
	CreatedAt              time.Time `json:"created_at"`
	UpdatedAt              time.Time `json:"updated_at"`
	BorrowerCharacterName  string    `json:"borrower_character_name,omitempty"`
	GuarantorCharacterName string    `json:"guarantor_character_name,omitempty"`
}

// Same states and principal cap as SecurityCommitments, summed across a page
// in one query. Both active and pending allocations reduce the *unallocated*
// amount. This display projection is never used to approve a loan.
func RequestCases(ctx context.Context, db DBTX, user string, ids []int64) ([]RequestCase, error) {
	if len(ids) == 0 {
		return []RequestCase{}, nil
	}
	rows, err := db.Query(ctx, `WITH commitments AS (
        SELECT case_id, sum(amount) AS allocated, bool_or(pending) AS pending,
            bool_or(delivery) AS delivery, bool_or(delivery AND amount=0) AS legacy,
            max(changed) AS changed
        FROM (
            SELECT case_id,CASE WHEN state IN ('invited','accepted','active') THEN amount_minor ELSE 0 END AS amount,
                state='invited' AS pending,false AS delivery, COALESCE(decided_at,created_at) AS changed
            FROM loan_guarantees WHERE case_id=ANY($2::bigint[])
            UNION ALL
            SELECT case_id, CASE WHEN state IN ('proposed','approved','held') THEN covered_minor ELSE 0 END,
                state='proposed',false,COALESCE(decided_at,created_at)
            FROM loan_collateral WHERE case_id=ANY($2::bigint[])
            UNION ALL
            SELECT case_id,CASE WHEN state='awaiting_delivery' THEN coverage_minor ELSE 0 END,
                false,state='awaiting_delivery',updated_at
            FROM loan_collateral_requests WHERE case_id=ANY($2::bigint[])
        ) AS items GROUP BY case_id
    )
    SELECT c.id,c.public_id,c.pool_id,p.lender_kind,p.lender_user_id,p.corporation_id,p.name,
        c.borrower_account_id,c.borrower_character_id,c.principal_minor,c.interest_minor,c.interest_rate_bps,
        c.total_due_minor,c.installment_count,c.interval_days,c.first_due_at,c.requested_due_at,c.state,
        c.terms_version,c.version,c.reviewer_id,c.review_note,c.created_at,c.accepted_at,c.funded_at,c.settled_at,
        GREATEST(c.updated_at,s.changed), LEAST(c.principal_minor,COALESCE(s.allocated,0))::bigint,
        COALESCE(s.pending,false), COALESCE(s.delivery,false), COALESCE(s.legacy,false)
    FROM loan_cases c JOIN loan_pools p ON p.id=c.pool_id
    LEFT JOIN commitments s ON s.case_id=c.id
    WHERE c.borrower_account_id=$1::uuid AND c.id=ANY($2::bigint[]) ORDER BY c.created_at DESC,c.id DESC`, user, ids)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (RequestCase, error) {
		var c RequestCase
		err := row.Scan(&c.ID, &c.PublicID, &c.PoolID, &c.LenderKind, &c.LenderUserID, &c.CorporationID, &c.PoolName,
			&c.BorrowerAccountID, &c.BorrowerCharacterID, &c.PrincipalMinor, &c.InterestMinor, &c.InterestRateBPS,
			&c.TotalDueMinor, &c.InstallmentCount, &c.IntervalDays, &c.FirstDueAt, &c.RequestedDueAt, &c.State,
			&c.TermsVersion, &c.Version, &c.ReviewerID, &c.ReviewNote, &c.CreatedAt, &c.AcceptedAt, &c.FundedAt, &c.SettledAt,
			&c.UpdatedAt, &c.CommittedMinor, &c.SecurityPending, &c.CollateralPending, &c.LegacyPending)
		return c, err
	})
}

func RequestGuarantees(ctx context.Context, db DBTX, user string, ids []int64) ([]RequestGuarantee, error) {
	if len(ids) == 0 {
		return []RequestGuarantee{}, nil
	}
	// A rejected loan retains its invitations so review reversal can restore
	// them. Return both states without rewriting the guarantor's decision.
	rows, err := db.Query(ctx, `SELECT g.id,g.case_id,g.guarantor_account_id,COALESCE(g.guarantor_character_id,0),g.amount_minor,
        g.state,g.version,c.public_id,c.borrower_account_id,c.borrower_character_id,c.principal_minor,
        c.state,g.created_at,GREATEST(COALESCE(g.decided_at,g.created_at),
            CASE WHEN g.state IN ('invited','accepted','active') THEN c.updated_at END)
        FROM loan_guarantees g JOIN loan_cases c ON c.id=g.case_id
        WHERE g.guarantor_account_id=$1::uuid AND g.id=ANY($2::bigint[])
        ORDER BY g.created_at DESC,g.id DESC`, user, ids)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (RequestGuarantee, error) {
		var g RequestGuarantee
		err := row.Scan(&g.ID, &g.CaseID, &g.GuarantorAccountID, &g.GuarantorCharacterID, &g.AmountMinor,
			&g.State, &g.Version, &g.CasePublicID, &g.BorrowerAccountID, &g.BorrowerCharacterID, &g.PrincipalMinor, &g.CaseState, &g.CreatedAt, &g.UpdatedAt)
		return g, err
	})
}

func RequestContributions(ctx context.Context, db DBTX, user string, ids []int64) ([]RequestContribution, error) {
	if len(ids) == 0 {
		return []RequestContribution{}, nil
	}
	// Contributions have no updated_at. Cancellation time is recorded only
	// in the module audit. Use the immutable contribution ID, also after merges.
	rows, err := db.Query(ctx, `WITH mine AS (
        SELECT `+contributionFields+` FROM loan_contributions
        WHERE account_id=$1::uuid AND id=ANY($2::bigint[])
    ), cancelled AS (
        SELECT a.after_state->>'id' AS ref, max(a.created_at) AS cancelled_at
        FROM loan_audit a JOIN mine m ON m.state='cancelled' AND a.after_state->>'id'=m.id::text
        WHERE a.case_id IS NULL AND a.action='contribution_cancelled'
        GROUP BY a.after_state->>'id'
    )
    SELECT m.*,COALESCE(m.funded_at,c.cancelled_at,m.created_at)
    FROM mine m LEFT JOIN cancelled c ON m.id::text=c.ref
    ORDER BY m.created_at DESC,m.id DESC`, user, ids)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (RequestContribution, error) {
		var c RequestContribution
		err := row.Scan(&c.ID, &c.PoolID, &c.AccountID, &c.LenderKind, &c.SourceCharacterID, &c.CorporationID,
			&c.AmountMinor, &c.State, &c.ContractID, &c.Version, &c.CreatedAt, &c.FundedAt, &c.UpdatedAt)
		return c, err
	})
}

package store

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// DBTX is intentionally private to loan. Other modules use the loan service,
// never these queries or tables.
type DBTX interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
	Query(context.Context, string, ...any) (pgx.Rows, error)
	QueryRow(context.Context, string, ...any) pgx.Row
}

type Pool struct {
	IsShared               bool            `json:"is_shared"`
	CustodianCharacterID   *int64          `json:"custodian_character_id,string"`
	CustodianCharacterName string          `json:"custodian_character_name,omitempty"`
	ID                     int64           `json:"id,string"`
	LenderKind             string          `json:"lender_kind"`
	LenderUserID           *string         `json:"lender_user_id"`
	CorporationID          *int64          `json:"corporation_id,string"`
	Name                   string          `json:"name"`
	State                  string          `json:"state"`
	Config                 json.RawMessage `json:"config"`
	Version                int64           `json:"version"`
}

type Credit struct {
	GuaranteeLimitMinor         int64     `json:"guarantee_limit_minor"`
	AssetSupportLimitMinor      int64     `json:"asset_support_limit_minor"`
	MonthlyIncomeMinor          int64     `json:"monthly_income_minor"`
	MonthlyExpenseMinor         int64     `json:"monthly_expense_minor"`
	IncomeAvailable             bool      `json:"income_available"`
	PolicyVersion               int64     `json:"policy_version"`
	AccountID                   string    `json:"account_id"`
	Score                       *int      `json:"score"`
	TotalLimitMinor             int64     `json:"total_limit_minor"`
	UnsecuredLimitMinor         int64     `json:"unsecured_limit_minor"`
	State                       string    `json:"state"`
	RuleVersion                 string    `json:"rule_version"`
	Reason                      string    `json:"reason"`
	Version                     int64     `json:"version"`
	EvaluatedAt                 time.Time `json:"evaluated_at"`
	EvidenceCutoff              time.Time `json:"evidence_cutoff"`
	SettledLoans                int       `json:"settled_loans"`
	ActiveLoans                 int       `json:"active_loans"`
	DefaultedLoans              int       `json:"defaulted_loans"`
	PaidInstallments            int       `json:"paid_installments"`
	TotalInstallments           int       `json:"total_installments"`
	OverdueInstallments         int       `json:"overdue_installments"`
	RepaymentPoints             int       `json:"repayment_points"`
	LeveragePoints              int       `json:"leverage_points"`
	SecurityPoints              int       `json:"security_points"`
	PAPPoints                   int       `json:"pap_points"`
	CorporationAttendancePoints int       `json:"corporation_attendance_points"`
	AllianceFulfillmentPoints   int       `json:"alliance_fulfillment_points"`
	CorporationAttendanceBPS    int32     `json:"corporation_attendance_bps"`
	CorporationEligibleEvents   int64     `json:"corporation_eligible_events"`
	CorporationAttendedEvents   int64     `json:"corporation_attended_events"`
	AllianceFulfillmentBPS      int32     `json:"alliance_fulfillment_bps"`
	AllianceEligibleMonths      int64     `json:"alliance_eligible_months"`
	AllianceFulfilledMonths     int64     `json:"alliance_fulfilled_months"`
	AssetPoints                 int       `json:"asset_points"`
	AssetValueMinor             int64     `json:"asset_value_minor"`
	Evidence                    string    `json:"evidence"`
}

type CreditSignals struct {
	SettledLoans        int
	ActiveLoans         int
	DefaultedLoans      int
	PaidInstallments    int
	TotalInstallments   int
	OverdueInstallments int
	OutstandingMinor    int64
	SecurityDisputes    int
}

type CreditEvaluation struct {
	ID                     int64           `json:"id,string"`
	AccountID              string          `json:"account_id"`
	PolicyVersion          string          `json:"policy_version"`
	Score                  int             `json:"score"`
	TotalLimitMinor        int64           `json:"total_limit_minor"`
	UnsecuredLimitMinor    int64           `json:"unsecured_limit_minor"`
	GuaranteeLimitMinor    int64           `json:"guarantee_limit_minor"`
	AssetSupportLimitMinor int64           `json:"asset_support_limit_minor"`
	State                  string          `json:"state"`
	FactorScores           json.RawMessage `json:"factor_scores"`
	Evidence               json.RawMessage `json:"evidence"`
	EvidenceCutoff         time.Time       `json:"evidence_cutoff"`
	EvaluatedAt            time.Time       `json:"evaluated_at"`
}

type Case struct {
	ID                  int64      `json:"id,string"`
	PublicID            string     `json:"public_id"`
	PoolID              int64      `json:"pool_id,string"`
	LenderKind          string     `json:"lender_kind"`
	LenderUserID        *string    `json:"lender_user_id"`
	CorporationID       *int64     `json:"corporation_id,string"`
	PoolName            string     `json:"pool_name"`
	BorrowerAccountID   string     `json:"borrower_account_id"`
	BorrowerCharacterID int64      `json:"borrower_character_id,string"`
	PrincipalMinor      int64      `json:"principal_minor"`
	InterestMinor       int64      `json:"interest_minor"`
	InterestRateBPS     int        `json:"interest_rate_bps"`
	TotalDueMinor       int64      `json:"total_due_minor"`
	InstallmentCount    int        `json:"installment_count"`
	IntervalDays        int        `json:"interval_days"`
	FirstDueAt          *time.Time `json:"first_due_at,omitempty"`
	RequestedDueAt      *time.Time `json:"requested_due_at,omitempty"`
	State               string     `json:"state"`
	TermsVersion        int64      `json:"terms_version"`
	Version             int64      `json:"version"`
	ReviewerID          *string    `json:"reviewer_id"`
	ReviewNote          string     `json:"review_note"`
	CreatedAt           time.Time  `json:"created_at"`
	AcceptedAt          *time.Time `json:"accepted_at"`
	FundedAt            *time.Time `json:"funded_at"`
	SettledAt           *time.Time `json:"settled_at"`
}
type ApprovalSnapshotRow struct {
	Case
	OccurredAt  time.Time
	ProcessedBy []string
	History     bool
	Action      string
	CanRevert   bool
}

type Installment struct {
	ID                 int64     `json:"id,string"`
	Sequence           int       `json:"sequence"`
	DueAt              time.Time `json:"due_at"`
	PrincipalMinor     int64     `json:"principal_minor"`
	InterestMinor      int64     `json:"interest_minor"`
	PaidPrincipalMinor int64     `json:"paid_principal_minor"`
	PaidInterestMinor  int64     `json:"paid_interest_minor"`
	State              string    `json:"state"`
}

type Payment struct {
	ID                   int64           `json:"id,string"`
	PublicID             string          `json:"public_id"`
	CaseID               int64           `json:"case_id,string"`
	Kind                 string          `json:"kind"`
	PayerAccountID       *string         `json:"payer_account_id"`
	RecipientAccountID   *string         `json:"recipient_account_id"`
	RecipientCharacterID int64           `json:"recipient_character_id,string"`
	ExpectedMinor        int64           `json:"expected_minor"`
	ContractKind         string          `json:"contract_kind"`
	ContractOwnerID      int64           `json:"contract_owner_id,string"`
	ContractID           int64           `json:"contract_id,string"`
	State                string          `json:"state"`
	Evidence             json.RawMessage `json:"evidence"`
	Version              int64           `json:"version"`
}

type Guarantee struct {
	ID                   int64  `json:"id,string"`
	CaseID               int64  `json:"case_id,string"`
	GuarantorAccountID   string `json:"guarantor_account_id"`
	GuarantorCharacterID int64  `json:"guarantor_character_id,string"`
	AmountMinor          int64  `json:"amount_minor"`
	State                string `json:"state"`
	Version              int64  `json:"version"`
	CasePublicID         string `json:"case_public_id,omitempty"`
	BorrowerAccountID    string `json:"borrower_account_id,omitempty"`
	BorrowerCharacterID  int64  `json:"borrower_character_id,string,omitempty"`
	PrincipalMinor       int64  `json:"principal_minor,omitempty"`
}

type Collateral struct {
	ID              int64           `json:"id,string"`
	CaseID          int64           `json:"case_id,string"`
	OwnerAccountID  string          `json:"owner_account_id"`
	ContractKind    string          `json:"contract_kind"`
	ContractOwnerID int64           `json:"contract_owner_id,string"`
	ContractID      int64           `json:"contract_id,string"`
	Items           json.RawMessage `json:"items"`
	ValuationMinor  int64           `json:"valuation_minor"`
	HaircutBPS      int             `json:"haircut_bps"`
	CoveredMinor    int64           `json:"covered_minor"`
	State           string          `json:"state"`
	Version         int64           `json:"version"`
}

func ListPools(ctx context.Context, db DBTX, user string) ([]Pool, error) {
	rows, err := db.Query(ctx, `SELECT id,lender_kind,lender_user_id,corporation_id,name,state,config,version,is_shared,custodian_character_id FROM loan_pools WHERE state='open' AND (lender_kind='personal' AND lender_user_id=$1::uuid OR lender_kind='corporation') ORDER BY id`, user)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Pool{}
	for rows.Next() {
		var p Pool
		if err := rows.Scan(&p.ID, &p.LenderKind, &p.LenderUserID, &p.CorporationID, &p.Name, &p.State, &p.Config, &p.Version, &p.IsShared, &p.CustodianCharacterID); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func ListAllPools(ctx context.Context, db DBTX) ([]Pool, error) {
	rows, err := db.Query(ctx, `SELECT id,lender_kind,lender_user_id,corporation_id,name,state,config,version,is_shared,custodian_character_id FROM loan_pools WHERE state<>'closed' ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Pool{}
	for rows.Next() {
		var p Pool
		if err := rows.Scan(&p.ID, &p.LenderKind, &p.LenderUserID, &p.CorporationID, &p.Name, &p.State, &p.Config, &p.Version, &p.IsShared, &p.CustodianCharacterID); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func GetPool(ctx context.Context, db DBTX, id int64) (Pool, error) {
	var p Pool
	err := db.QueryRow(ctx, `SELECT id,lender_kind,lender_user_id,corporation_id,name,state,config,version,is_shared,custodian_character_id FROM loan_pools WHERE id=$1`, id).Scan(&p.ID, &p.LenderKind, &p.LenderUserID, &p.CorporationID, &p.Name, &p.State, &p.Config, &p.Version, &p.IsShared, &p.CustodianCharacterID)
	return p, err
}

func CreditSignalsFor(ctx context.Context, db DBTX, account string) (CreditSignals, error) {
	var s CreditSignals
	err := db.QueryRow(ctx, `
		SELECT
			(SELECT count(*) FROM loan_cases WHERE borrower_account_id=$1::uuid AND state='settled'),
			(SELECT count(*) FROM loan_cases WHERE borrower_account_id=$1::uuid AND state IN ('approved','funding','active')),
			(SELECT count(*) FROM loan_cases WHERE borrower_account_id=$1::uuid AND state='defaulted'),
			(SELECT count(*) FROM loan_installments i JOIN loan_cases c ON c.id=i.case_id WHERE c.borrower_account_id=$1::uuid AND i.state='paid'),
			(SELECT count(*) FROM loan_installments i JOIN loan_cases c ON c.id=i.case_id WHERE c.borrower_account_id=$1::uuid),
			(SELECT count(*) FROM loan_installments i JOIN loan_cases c ON c.id=i.case_id WHERE c.borrower_account_id=$1::uuid AND i.state <> 'paid' AND i.due_at < now())
			,(SELECT COALESCE(sum(principal_minor),0) FROM loan_cases WHERE borrower_account_id=$1::uuid AND state IN ('approved','funding','active','defaulted'))
			,(SELECT count(*) FROM loan_guarantees g JOIN loan_cases c ON c.id=g.case_id WHERE g.guarantor_account_id=$1::uuid AND g.state IN ('disputed','called'))
	`, account).Scan(&s.SettledLoans, &s.ActiveLoans, &s.DefaultedLoans, &s.PaidInstallments, &s.TotalInstallments, &s.OverdueInstallments, &s.OutstandingMinor, &s.SecurityDisputes)
	return s, err
}

func RecordCreditEvaluation(ctx context.Context, db DBTX, e CreditEvaluation) (CreditEvaluation, error) {
	var out CreditEvaluation
	err := db.QueryRow(ctx, `
		INSERT INTO loan_credit_evaluations(account_id,policy_version,score,total_limit_minor,unsecured_limit_minor,guarantee_limit_minor,asset_support_limit_minor,state,factor_scores,evidence,evidence_cutoff,evaluated_at)
		VALUES($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
		RETURNING id,account_id,policy_version,score,total_limit_minor,unsecured_limit_minor,guarantee_limit_minor,asset_support_limit_minor,state,factor_scores,evidence,evidence_cutoff,evaluated_at`,
		e.AccountID, e.PolicyVersion, e.Score, e.TotalLimitMinor, e.UnsecuredLimitMinor, e.GuaranteeLimitMinor, e.AssetSupportLimitMinor, e.State, e.FactorScores, e.Evidence, e.EvidenceCutoff, e.EvaluatedAt).
		Scan(&out.ID, &out.AccountID, &out.PolicyVersion, &out.Score, &out.TotalLimitMinor, &out.UnsecuredLimitMinor, &out.GuaranteeLimitMinor, &out.AssetSupportLimitMinor, &out.State, &out.FactorScores, &out.Evidence, &out.EvidenceCutoff, &out.EvaluatedAt)
	return out, err
}

func SecurityAccounts(ctx context.Context, db DBTX, caseID int64) ([]string, error) {
	rows, err := db.Query(ctx, `SELECT DISTINCT guarantor_account_id::text FROM loan_guarantees WHERE case_id=$1 AND state IN ('accepted','active') ORDER BY guarantor_account_id`, caseID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

func CreateCase(ctx context.Context, db DBTX, public string, poolID int64, borrower string, character, principal, interest int64, rateBPS, count, interval int, first, requestedDue *time.Time) (Case, error) {
	var c Case
	err := db.QueryRow(ctx, `INSERT INTO loan_cases(public_id,pool_id,borrower_account_id,borrower_character_id,principal_minor,interest_minor,interest_rate_bps,total_due_minor,installment_count,interval_days,first_due_at,requested_due_at) VALUES($1,$2,$3::uuid,$4,$5,$6,$7,$5::bigint+$6::bigint,$8,$9,$10,$11) RETURNING id,public_id,pool_id,borrower_account_id,borrower_character_id,principal_minor,interest_minor,interest_rate_bps,total_due_minor,installment_count,interval_days,first_due_at,requested_due_at,state,terms_version,version,reviewer_id,review_note,created_at,accepted_at,funded_at,settled_at`, public, poolID, borrower, character, principal, interest, rateBPS, count, interval, first, requestedDue).Scan(&c.ID, &c.PublicID, &c.PoolID, &c.BorrowerAccountID, &c.BorrowerCharacterID, &c.PrincipalMinor, &c.InterestMinor, &c.InterestRateBPS, &c.TotalDueMinor, &c.InstallmentCount, &c.IntervalDays, &c.FirstDueAt, &c.RequestedDueAt, &c.State, &c.TermsVersion, &c.Version, &c.ReviewerID, &c.ReviewNote, &c.CreatedAt, &c.AcceptedAt, &c.FundedAt, &c.SettledAt)
	return c, err
}

func CreateInstallments(ctx context.Context, db DBTX, caseID int64, rows []Installment) error {
	for _, i := range rows {
		if _, err := db.Exec(ctx, `INSERT INTO loan_installments(case_id,sequence,due_at,principal_minor,interest_minor,state) VALUES($1,$2,$3,$4,$5,CASE WHEN $4::bigint=0 AND $5::bigint=0 THEN 'paid' ELSE 'pending' END)`, caseID, i.Sequence, i.DueAt, i.PrincipalMinor, i.InterestMinor); err != nil {
			return err
		}
	}
	return nil
}

func ActivateCase(ctx context.Context, db DBTX, id, version int64, firstDueAt, fundedAt time.Time, intervalDays int, interest int64) (Case, error) {
	var c Case
	err := db.QueryRow(ctx, `UPDATE loan_cases SET state='active',version=version+1,updated_at=now(),funded_at=$2,first_due_at=$3,interval_days=$5,interest_minor=$6,total_due_minor=principal_minor+$6::bigint WHERE id=$1 AND version=$4 AND state IN ('approved','funding') RETURNING id,public_id,pool_id,borrower_account_id,borrower_character_id,principal_minor,interest_minor,interest_rate_bps,total_due_minor,installment_count,interval_days,first_due_at,requested_due_at,state,terms_version,version,reviewer_id,review_note,created_at,accepted_at,funded_at,settled_at`, id, fundedAt, firstDueAt, version, intervalDays, interest).Scan(&c.ID, &c.PublicID, &c.PoolID, &c.BorrowerAccountID, &c.BorrowerCharacterID, &c.PrincipalMinor, &c.InterestMinor, &c.InterestRateBPS, &c.TotalDueMinor, &c.InstallmentCount, &c.IntervalDays, &c.FirstDueAt, &c.RequestedDueAt, &c.State, &c.TermsVersion, &c.Version, &c.ReviewerID, &c.ReviewNote, &c.CreatedAt, &c.AcceptedAt, &c.FundedAt, &c.SettledAt)
	return c, err
}

func GetCase(ctx context.Context, db DBTX, id int64) (Case, error) {
	var c Case
	err := db.QueryRow(ctx, `SELECT c.id,c.public_id,c.pool_id,p.lender_kind,p.lender_user_id,p.corporation_id,p.name,c.borrower_account_id,c.borrower_character_id,c.principal_minor,c.interest_minor,c.interest_rate_bps,c.total_due_minor,c.installment_count,c.interval_days,c.first_due_at,c.requested_due_at,c.state,c.terms_version,c.version,c.reviewer_id,c.review_note,c.created_at,c.accepted_at,c.funded_at,c.settled_at FROM loan_cases c JOIN loan_pools p ON p.id=c.pool_id WHERE c.id=$1`, id).Scan(&c.ID, &c.PublicID, &c.PoolID, &c.LenderKind, &c.LenderUserID, &c.CorporationID, &c.PoolName, &c.BorrowerAccountID, &c.BorrowerCharacterID, &c.PrincipalMinor, &c.InterestMinor, &c.InterestRateBPS, &c.TotalDueMinor, &c.InstallmentCount, &c.IntervalDays, &c.FirstDueAt, &c.RequestedDueAt, &c.State, &c.TermsVersion, &c.Version, &c.ReviewerID, &c.ReviewNote, &c.CreatedAt, &c.AcceptedAt, &c.FundedAt, &c.SettledAt)
	return c, err
}

func ListCases(ctx context.Context, db DBTX, account string, all bool) ([]Case, error) {
	query := `SELECT c.id,c.public_id,c.pool_id,p.lender_kind,p.lender_user_id,p.corporation_id,p.name,c.borrower_account_id,c.borrower_character_id,c.principal_minor,c.interest_minor,c.interest_rate_bps,c.total_due_minor,c.installment_count,c.interval_days,c.first_due_at,c.requested_due_at,c.state,c.terms_version,c.version,c.reviewer_id,c.review_note,c.created_at,c.accepted_at,c.funded_at,c.settled_at FROM loan_cases c JOIN loan_pools p ON p.id=c.pool_id WHERE c.borrower_account_id=$1::uuid OR p.lender_kind='personal' AND p.lender_user_id=$1::uuid ORDER BY c.created_at DESC`
	args := []any{account}
	if all {
		query = strings.Replace(query, "WHERE c.borrower_account_id=$1::uuid OR p.lender_kind='personal' AND p.lender_user_id=$1::uuid", "", 1)
		args = []any{}
	}
	rows, err := db.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Case{}
	for rows.Next() {
		var c Case
		if err := rows.Scan(&c.ID, &c.PublicID, &c.PoolID, &c.LenderKind, &c.LenderUserID, &c.CorporationID, &c.PoolName, &c.BorrowerAccountID, &c.BorrowerCharacterID, &c.PrincipalMinor, &c.InterestMinor, &c.InterestRateBPS, &c.TotalDueMinor, &c.InstallmentCount, &c.IntervalDays, &c.FirstDueAt, &c.RequestedDueAt, &c.State, &c.TermsVersion, &c.Version, &c.ReviewerID, &c.ReviewNote, &c.CreatedAt, &c.AcceptedAt, &c.FundedAt, &c.SettledAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// SnapshotCases returns the source-owned summaries used by the approval
// projector. The central approval index applies reviewer corporation scope;
// this function performs no actor authorization.
func SnapshotCases(ctx context.Context, db DBTX) ([]ApprovalSnapshotRow, error) {
	return approvalCases(ctx, db, 0)
}

// ApprovalCase is the single-case equivalent of SnapshotCases. Callers must
// still check current management rights for the returned corporation.
func ApprovalCase(ctx context.Context, db DBTX, id int64) (ApprovalSnapshotRow, error) {
	if id <= 0 {
		return ApprovalSnapshotRow{}, pgx.ErrNoRows
	}
	rows, err := approvalCases(ctx, db, id)
	if err != nil {
		return ApprovalSnapshotRow{}, err
	}
	if len(rows) != 1 {
		return ApprovalSnapshotRow{}, pgx.ErrNoRows
	}
	return rows[0], nil
}

// ApprovalRevertibleSQL is shared by the source list and the projector.
// Even an unverified payment intent blocks reopening the original decision.
const ApprovalRevertibleSQL = `(c.state IN ('approved','rejected') AND c.funded_at IS NULL
 AND NOT EXISTS (SELECT 1 FROM loan_payment_intents i WHERE i.case_id=c.id))`

func approvalCases(ctx context.Context, db DBTX, id int64) ([]ApprovalSnapshotRow, error) {
	// Match approvalQueue's latest human review or reversion for both the
	// history row and the "mine" filter. Earlier actions stay in loan_audit.
	query := `
		SELECT c.id,c.public_id,c.pool_id,p.lender_kind,p.lender_user_id,p.corporation_id,p.name,
		       c.borrower_account_id,c.borrower_character_id,c.principal_minor,c.interest_minor,
		       c.interest_rate_bps,c.total_due_minor,c.installment_count,c.interval_days,c.first_due_at,
		       c.requested_due_at,c.state,c.terms_version,c.version,c.reviewer_id,c.review_note,
		       c.created_at,c.accepted_at,c.funded_at,c.settled_at,
		       CASE WHEN a.actor_id IS NULL THEN '{}'::text[] ELSE ARRAY[a.actor_id::text] END,
		       (a.actor_id IS NOT NULL OR c.state<>'submitted'),
		       coalesce(a.created_at,c.updated_at,c.created_at),coalesce(a.action,''),` + ApprovalRevertibleSQL + `
		FROM loan_cases c JOIN loan_pools p ON p.id=c.pool_id
		LEFT JOIN LATERAL (
		    SELECT actor_id,action,created_at FROM loan_audit
		    WHERE case_id=c.id AND action IN ('review','revert_review') ORDER BY id DESC LIMIT 1
		) a ON true
		WHERE p.lender_kind='corporation' AND p.corporation_id IS NOT NULL`
	var args []any
	if id > 0 {
		query += " AND c.id=$1"
		args = append(args, id)
	}
	rows, err := db.Query(ctx, query+" ORDER BY c.id", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ApprovalSnapshotRow{}
	for rows.Next() {
		var c ApprovalSnapshotRow
		if err := rows.Scan(&c.ID, &c.PublicID, &c.PoolID, &c.LenderKind, &c.LenderUserID, &c.CorporationID, &c.PoolName, &c.BorrowerAccountID, &c.BorrowerCharacterID, &c.PrincipalMinor, &c.InterestMinor, &c.InterestRateBPS, &c.TotalDueMinor, &c.InstallmentCount, &c.IntervalDays, &c.FirstDueAt, &c.RequestedDueAt, &c.State, &c.TermsVersion, &c.Version, &c.ReviewerID, &c.ReviewNote, &c.CreatedAt, &c.AcceptedAt, &c.FundedAt, &c.SettledAt, &c.ProcessedBy, &c.History, &c.OccurredAt, &c.Action, &c.CanRevert); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func ApprovalBorrowers(ctx context.Context, db DBTX, corporations []int64) ([]string, error) {
	rows, err := db.Query(ctx, `SELECT DISTINCT c.borrower_account_id::text
		FROM loan_cases c JOIN loan_pools p ON p.id=c.pool_id
		WHERE p.lender_kind='corporation' AND p.corporation_id=ANY($1::bigint[])`, corporations)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

func ListCasesForCorporations(ctx context.Context, db DBTX, account string, corporations []int64) ([]Case, error) {
	if len(corporations) == 0 {
		return ListCases(ctx, db, account, false)
	}
	rows, err := db.Query(ctx, `SELECT c.id,c.public_id,c.pool_id,p.lender_kind,p.lender_user_id,p.corporation_id,p.name,c.borrower_account_id,c.borrower_character_id,c.principal_minor,c.interest_minor,c.interest_rate_bps,c.total_due_minor,c.installment_count,c.interval_days,c.first_due_at,c.requested_due_at,c.state,c.terms_version,c.version,c.reviewer_id,c.review_note,c.created_at,c.accepted_at,c.funded_at,c.settled_at FROM loan_cases c JOIN loan_pools p ON p.id=c.pool_id WHERE c.borrower_account_id=$1::uuid OR p.lender_kind='personal' AND p.lender_user_id=$1::uuid OR p.corporation_id=ANY($2::bigint[]) ORDER BY c.created_at DESC`, account, corporations)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Case{}
	for rows.Next() {
		var c Case
		if err := rows.Scan(&c.ID, &c.PublicID, &c.PoolID, &c.LenderKind, &c.LenderUserID, &c.CorporationID, &c.PoolName, &c.BorrowerAccountID, &c.BorrowerCharacterID, &c.PrincipalMinor, &c.InterestMinor, &c.InterestRateBPS, &c.TotalDueMinor, &c.InstallmentCount, &c.IntervalDays, &c.FirstDueAt, &c.RequestedDueAt, &c.State, &c.TermsVersion, &c.Version, &c.ReviewerID, &c.ReviewNote, &c.CreatedAt, &c.AcceptedAt, &c.FundedAt, &c.SettledAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func Installments(ctx context.Context, db DBTX, caseID int64) ([]Installment, error) {
	rows, e := db.Query(ctx, `SELECT id,sequence,due_at,principal_minor,interest_minor,paid_principal_minor,paid_interest_minor,state FROM loan_installments WHERE case_id=$1 ORDER BY sequence`, caseID)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []Installment{}
	for rows.Next() {
		var i Installment
		if e := rows.Scan(&i.ID, &i.Sequence, &i.DueAt, &i.PrincipalMinor, &i.InterestMinor, &i.PaidPrincipalMinor, &i.PaidInterestMinor, &i.State); e != nil {
			return nil, e
		}
		out = append(out, i)
	}
	return out, rows.Err()
}
func UsedPrincipal(ctx context.Context, db DBTX, account string) (int64, error) {
	var n int64
	err := db.QueryRow(ctx, `SELECT COALESCE(sum(principal_minor),0) FROM loan_cases WHERE borrower_account_id=$1::uuid AND state IN ('approved','funding','active','defaulted')`, account).Scan(&n)
	return n, err
}

// UsedResponsibility includes the account's own approved or active principal
// and every accepted guarantee whose case has not been rejected, cancelled, or
// settled. Accepted guarantees reserve capacity even while their case is still
// awaiting loan approval.
func UsedResponsibility(ctx context.Context, db DBTX, account string) (int64, error) {
	var n int64
	err := db.QueryRow(ctx, `SELECT
		COALESCE((SELECT sum(principal_minor) FROM loan_cases WHERE borrower_account_id=$1::uuid AND state IN ('approved','funding','active','defaulted')),0)
		+ COALESCE((SELECT sum(g.amount_minor) FROM loan_guarantees g JOIN loan_cases c ON c.id=g.case_id WHERE g.guarantor_account_id=$1::uuid AND g.state IN ('accepted','active') AND c.state NOT IN ('rejected','cancelled','settled')),0)`, account).Scan(&n)
	return n, err
}

func Coverage(ctx context.Context, db DBTX, caseID int64) (int64, error) {
	var g, k int64
	if err := db.QueryRow(ctx, `SELECT COALESCE(sum(amount_minor),0) FROM loan_guarantees WHERE case_id=$1 AND state IN ('accepted','active')`, caseID).Scan(&g); err != nil {
		return 0, err
	}
	if err := db.QueryRow(ctx, `SELECT COALESCE(sum(covered_minor),0) FROM loan_collateral WHERE case_id=$1 AND state IN ('approved','held')`, caseID).Scan(&k); err != nil {
		return 0, err
	}
	return g + k, nil
}

func TransitionCase(ctx context.Context, db DBTX, id, version int64, state, actor, note string) (Case, error) {
	var c Case
	err := db.QueryRow(ctx, `UPDATE loan_cases SET state=$2,reviewer_id=$3::uuid,review_note=$4,version=version+1,updated_at=now(),accepted_at=CASE WHEN $2='approved' THEN now() ELSE accepted_at END,funded_at=CASE WHEN $2='active' THEN now() ELSE funded_at END,settled_at=CASE WHEN $2='settled' THEN now() ELSE settled_at END WHERE id=$1 AND version=$5 RETURNING id,public_id,pool_id,borrower_account_id,borrower_character_id,principal_minor,interest_minor,interest_rate_bps,total_due_minor,installment_count,interval_days,first_due_at,requested_due_at,state,terms_version,version,reviewer_id,review_note,created_at,accepted_at,funded_at,settled_at`, id, state, actor, note, version).Scan(&c.ID, &c.PublicID, &c.PoolID, &c.BorrowerAccountID, &c.BorrowerCharacterID, &c.PrincipalMinor, &c.InterestMinor, &c.InterestRateBPS, &c.TotalDueMinor, &c.InstallmentCount, &c.IntervalDays, &c.FirstDueAt, &c.RequestedDueAt, &c.State, &c.TermsVersion, &c.Version, &c.ReviewerID, &c.ReviewNote, &c.CreatedAt, &c.AcceptedAt, &c.FundedAt, &c.SettledAt)
	return c, err
}

func CreatePayment(ctx context.Context, db DBTX, public string, caseID int64, kind, payer, recipient string, character, expected int64, contractKind string, owner, contractID int64, actor string) (Payment, error) {
	var p Payment
	err := db.QueryRow(ctx, `INSERT INTO loan_payment_intents(public_id,case_id,kind,payer_account_id,recipient_account_id,recipient_character_id,expected_minor,contract_kind,contract_owner_id,contract_id,created_by) VALUES($1,$2,$3,NULLIF($4,'')::uuid,NULLIF($5,'')::uuid,$6,$7,$8,$9,$10,$11::uuid) RETURNING id,public_id,case_id,kind,payer_account_id,recipient_account_id,recipient_character_id,expected_minor,contract_kind,contract_owner_id,contract_id,state,evidence,version`, public, caseID, kind, payer, recipient, character, expected, contractKind, owner, contractID, actor).Scan(&p.ID, &p.PublicID, &p.CaseID, &p.Kind, &p.PayerAccountID, &p.RecipientAccountID, &p.RecipientCharacterID, &p.ExpectedMinor, &p.ContractKind, &p.ContractOwnerID, &p.ContractID, &p.State, &p.Evidence, &p.Version)
	return p, err
}
func GetPayment(ctx context.Context, db DBTX, id int64) (Payment, error) {
	var p Payment
	err := db.QueryRow(ctx, `SELECT id,public_id,case_id,kind,payer_account_id,recipient_account_id,recipient_character_id,expected_minor,contract_kind,contract_owner_id,contract_id,state,evidence,version FROM loan_payment_intents WHERE id=$1`, id).Scan(&p.ID, &p.PublicID, &p.CaseID, &p.Kind, &p.PayerAccountID, &p.RecipientAccountID, &p.RecipientCharacterID, &p.ExpectedMinor, &p.ContractKind, &p.ContractOwnerID, &p.ContractID, &p.State, &p.Evidence, &p.Version)
	return p, err
}
func VerifyPayment(ctx context.Context, db DBTX, id, version int64, evidence json.RawMessage) (Payment, error) {
	var p Payment
	err := db.QueryRow(ctx, `UPDATE loan_payment_intents SET state='verified',evidence=$2,verified_at=now(),version=version+1 WHERE id=$1 AND version=$3 RETURNING id,public_id,case_id,kind,payer_account_id,recipient_account_id,recipient_character_id,expected_minor,contract_kind,contract_owner_id,contract_id,state,evidence,version`, id, evidence, version).Scan(&p.ID, &p.PublicID, &p.CaseID, &p.Kind, &p.PayerAccountID, &p.RecipientAccountID, &p.RecipientCharacterID, &p.ExpectedMinor, &p.ContractKind, &p.ContractOwnerID, &p.ContractID, &p.State, &p.Evidence, &p.Version)
	return p, err
}
func ApplyRepayment(ctx context.Context, db DBTX, caseID int64, allocations []struct{ ID, Principal, Interest int64 }) error {
	for _, a := range allocations {
		if _, err := db.Exec(ctx, `UPDATE loan_installments SET paid_principal_minor=paid_principal_minor+$2,paid_interest_minor=paid_interest_minor+$3,state=CASE WHEN paid_principal_minor+$2=principal_minor AND paid_interest_minor+$3=interest_minor THEN 'paid' ELSE 'partial' END,version=version+1 WHERE id=$1 AND case_id=$4`, a.ID, a.Principal, a.Interest, caseID); err != nil {
			return err
		}
	}
	return nil
}
func CasePaid(ctx context.Context, db DBTX, caseID int64) (bool, error) {
	var ok bool
	err := db.QueryRow(ctx, `SELECT NOT EXISTS(SELECT 1 FROM loan_installments WHERE case_id=$1 AND state<>'paid')`, caseID).Scan(&ok)
	return ok, err
}

func AddGuarantee(ctx context.Context, db DBTX, caseID int64, guarantor string, characterID int64, amount int64, note string) (Guarantee, error) {
	var g Guarantee
	err := db.QueryRow(ctx, `INSERT INTO loan_guarantees(case_id,guarantor_account_id,guarantor_character_id,amount_minor,note) VALUES($1,$2::uuid,$3,$4,$5) RETURNING id,case_id,guarantor_account_id,COALESCE(guarantor_character_id,0),amount_minor,state,version`, caseID, guarantor, characterID, amount, note).Scan(&g.ID, &g.CaseID, &g.GuarantorAccountID, &g.GuarantorCharacterID, &g.AmountMinor, &g.State, &g.Version)
	return g, err
}
func DecideGuarantee(ctx context.Context, db DBTX, id, version int64, state string) (Guarantee, error) {
	var g Guarantee
	err := db.QueryRow(ctx, `UPDATE loan_guarantees SET state=$2,version=version+1,decided_at=now() WHERE id=$1 AND version=$3 RETURNING id,case_id,guarantor_account_id,COALESCE(guarantor_character_id,0),amount_minor,state,version`, id, state, version).Scan(&g.ID, &g.CaseID, &g.GuarantorAccountID, &g.GuarantorCharacterID, &g.AmountMinor, &g.State, &g.Version)
	return g, err
}
func ListGuarantees(ctx context.Context, db DBTX, caseID int64) ([]Guarantee, error) {
	rows, e := db.Query(ctx, `SELECT id,case_id,guarantor_account_id,COALESCE(guarantor_character_id,0),amount_minor,state,version FROM loan_guarantees WHERE case_id=$1 ORDER BY id`, caseID)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []Guarantee{}
	for rows.Next() {
		var g Guarantee
		if e := rows.Scan(&g.ID, &g.CaseID, &g.GuarantorAccountID, &g.GuarantorCharacterID, &g.AmountMinor, &g.State, &g.Version); e != nil {
			return nil, e
		}
		out = append(out, g)
	}
	return out, rows.Err()
}
func GetGuarantee(ctx context.Context, db DBTX, id int64) (Guarantee, error) {
	var g Guarantee
	err := db.QueryRow(ctx, `SELECT id,case_id,guarantor_account_id,COALESCE(guarantor_character_id,0),amount_minor,state,version FROM loan_guarantees WHERE id=$1`, id).Scan(&g.ID, &g.CaseID, &g.GuarantorAccountID, &g.GuarantorCharacterID, &g.AmountMinor, &g.State, &g.Version)
	return g, err
}

// Keep the original decision separate from whether the loan still accepts it.
type AccountGuarantee struct {
	Guarantee
	CaseState string `json:"case_state"`
}

func ListGuaranteesForAccount(ctx context.Context, db DBTX, account string) ([]AccountGuarantee, error) {
	rows, err := db.Query(ctx, `SELECT g.id,g.case_id,g.guarantor_account_id,COALESCE(g.guarantor_character_id,0),g.amount_minor,g.state,g.version,c.public_id,c.borrower_account_id,c.borrower_character_id,c.principal_minor,c.state FROM loan_guarantees g JOIN loan_cases c ON c.id=g.case_id WHERE g.guarantor_account_id=$1::uuid ORDER BY g.id DESC`, account)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	// Keep the JSON contract stable for callers: an empty invitation list is [] rather than null.
	out := []AccountGuarantee{}
	for rows.Next() {
		var g AccountGuarantee
		if err := rows.Scan(&g.ID, &g.CaseID, &g.GuarantorAccountID, &g.GuarantorCharacterID, &g.AmountMinor, &g.State, &g.Version, &g.CasePublicID, &g.BorrowerAccountID, &g.BorrowerCharacterID, &g.PrincipalMinor, &g.CaseState); err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

func ReleaseSecurity(ctx context.Context, db DBTX, caseID int64) error {
	if _, err := db.Exec(ctx, `UPDATE loan_guarantees SET state='released',version=version+1,decided_at=now() WHERE case_id=$1 AND state IN ('accepted','active')`, caseID); err != nil {
		return err
	}
	_, err := db.Exec(ctx, `UPDATE loan_collateral SET state='released',version=version+1,decided_at=now() WHERE case_id=$1 AND state IN ('approved','held')`, caseID)
	return err
}
func AddCollateral(ctx context.Context, db DBTX, caseID int64, owner, kind string, contractOwner, contractID int64, items json.RawMessage, valuation int64, haircut, covered int64) (Collateral, error) {
	var c Collateral
	err := db.QueryRow(ctx, `INSERT INTO loan_collateral(case_id,owner_account_id,contract_kind,contract_owner_id,contract_id,items,valuation_minor,haircut_bps,covered_minor) VALUES($1,$2::uuid,$3,$4,$5,$6,$7,$8,$9) RETURNING id,case_id,owner_account_id,contract_kind,contract_owner_id,contract_id,items,valuation_minor,haircut_bps,covered_minor,state,version`, caseID, owner, kind, contractOwner, contractID, items, valuation, haircut, covered).Scan(&c.ID, &c.CaseID, &c.OwnerAccountID, &c.ContractKind, &c.ContractOwnerID, &c.ContractID, &c.Items, &c.ValuationMinor, &c.HaircutBPS, &c.CoveredMinor, &c.State, &c.Version)
	return c, err
}
func DecideCollateral(ctx context.Context, db DBTX, id, version int64, state string) (Collateral, error) {
	var c Collateral
	err := db.QueryRow(ctx, `UPDATE loan_collateral SET state=$2,version=version+1,decided_at=now() WHERE id=$1 AND version=$3 RETURNING id,case_id,owner_account_id,contract_kind,contract_owner_id,contract_id,items,valuation_minor,haircut_bps,covered_minor,state,version`, id, state, version).Scan(&c.ID, &c.CaseID, &c.OwnerAccountID, &c.ContractKind, &c.ContractOwnerID, &c.ContractID, &c.Items, &c.ValuationMinor, &c.HaircutBPS, &c.CoveredMinor, &c.State, &c.Version)
	return c, err
}
func ListCollateral(ctx context.Context, db DBTX, caseID int64) ([]Collateral, error) {
	rows, e := db.Query(ctx, `SELECT id,case_id,owner_account_id,contract_kind,contract_owner_id,contract_id,items,valuation_minor,haircut_bps,covered_minor,state,version FROM loan_collateral WHERE case_id=$1 ORDER BY id`, caseID)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []Collateral{}
	for rows.Next() {
		var c Collateral
		if e := rows.Scan(&c.ID, &c.CaseID, &c.OwnerAccountID, &c.ContractKind, &c.ContractOwnerID, &c.ContractID, &c.Items, &c.ValuationMinor, &c.HaircutBPS, &c.CoveredMinor, &c.State, &c.Version); e != nil {
			return nil, e
		}
		out = append(out, c)
	}
	return out, rows.Err()
}
func GetCollateral(ctx context.Context, db DBTX, id int64) (Collateral, error) {
	var c Collateral
	err := db.QueryRow(ctx, `SELECT id,case_id,owner_account_id,contract_kind,contract_owner_id,contract_id,items,valuation_minor,haircut_bps,covered_minor,state,version FROM loan_collateral WHERE id=$1`, id).Scan(&c.ID, &c.CaseID, &c.OwnerAccountID, &c.ContractKind, &c.ContractOwnerID, &c.ContractID, &c.Items, &c.ValuationMinor, &c.HaircutBPS, &c.CoveredMinor, &c.State, &c.Version)
	return c, err
}

func CollateralItemsForAccount(ctx context.Context, db DBTX, account string) ([]json.RawMessage, error) {
	rows, err := db.Query(ctx, `SELECT items FROM loan_collateral WHERE owner_account_id=$1::uuid AND state IN ('proposed','approved','held') ORDER BY id`, account)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []json.RawMessage{}
	for rows.Next() {
		var items json.RawMessage
		if err := rows.Scan(&items); err != nil {
			return nil, err
		}
		out = append(out, items)
	}
	return out, rows.Err()
}

func Audit(ctx context.Context, db DBTX, caseID int64, actor, action string, before, after any) error {
	b, _ := json.Marshal(before)
	a, _ := json.Marshal(after)
	_, err := db.Exec(ctx, `INSERT INTO loan_audit(case_id,actor_id,action,before_state,after_state) VALUES(NULLIF($1,0),$2::uuid,$3,$4,$5)`, caseID, actor, action, b, a)
	return err
}

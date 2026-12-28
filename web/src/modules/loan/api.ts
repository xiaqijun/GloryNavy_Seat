import { msg } from "@/lib/i18n";
import { apiFetch, APIError, getData } from "@/lib/http";
import type { Owner } from "@/modules/eve/contracts-api";
import { paymentInput, confirmedPayment, type PaymentKind, type PaymentMatch } from "./payment";

export type Pool = { id: string; is_shared: boolean; lender_kind: "personal" | "corporation"; lender_user_id?: string; corporation_id?: string; name: string; state: string; config: Record<string, unknown>; version: number };
export type PoolSummary = { pending_minor: number; funded_minor: number; disbursed_minor?: number; cash_minor: number; reserved_minor: number; available_minor: number };
export type Contribution = { id: string; pool_id: string; account_id: string; lender_kind: "personal" | "corporation"; source_character_id: string; source_character_name?: string; corporation_id?: string; amount_minor: number; state: "pending" | "funded" | "cancelled"; contract_id?: string; version: number; created_at: string; funded_at?: string };
export type Credit = { account_id: string; score?: number; total_limit_minor: number; unsecured_limit_minor: number; guarantee_limit_minor?: number; asset_support_limit_minor?: number; monthly_income_minor?: number; monthly_expense_minor?: number; income_available?: boolean; policy_version?: number; state: string; rule_version: string; reason: string; version: number; repayment_points?: number; leverage_points?: number; security_points?: number; pap_points?: number; corporation_attendance_points?: number; alliance_fulfillment_points?: number; corporation_attendance_bps?: number; corporation_eligible_events?: number; corporation_attended_events?: number; alliance_fulfillment_bps?: number; alliance_eligible_months?: number; alliance_fulfilled_months?: number; asset_points?: number; asset_value_minor?: number; evidence?: string };
export type Case = { id: string; public_id: string; pool_id: string; pool_name: string; lender_kind: string; borrower_account_id: string; borrower_character_id: string; principal_minor: number; interest_minor: number; interest_rate_bps?: number; total_due_minor: number; installment_count: number; interval_days: number; first_due_at?: string | null; requested_due_at?: string | null; state: string; version: number; created_at: string };
export type Guarantee = { id: string; case_id: string; case_state?: string; guarantor_account_id: string; guarantor_character_id?: string; guarantor_character_name?: string; amount_minor: number; state: string; version: number; case_public_id?: string; borrower_account_id?: string; borrower_character_id?: string; principal_minor?: number };
export type Collateral = { id: string; case_id: string; owner_account_id: string; contract_kind: string; contract_owner_id: string; contract_id: string; valuation_minor: number; haircut_bps: number; covered_minor: number; state: string; version: number; items?: unknown[] };
export type Installment = { id: string; sequence: number; due_at: string; principal_minor: number; interest_minor: number; paid_principal_minor: number; paid_interest_minor: number; state: string };
export type AssetItem = { item_id?: string; type_id: string; quantity: string; name: string; included: boolean };
export type AssetChoice = { item_id: string; type_id: string; name: string; quantity: string; available: string; location_id: string; items: AssetItem[] };
export type AssetCatalog = { character_id: string; observed_at: string; items: AssetChoice[] };
export type CollateralRequest = { coverage_minor?: number; valuation_minor?: number; id: string; public_id: string; case_id: string; source_character_id: string; recipient_character_id: string; items: AssetItem[]; observed_at: string; state: "awaiting_delivery" | "delivered" | "cancelled"; collateral_id?: string; version: number; created_at: string };
export type SecuritySummary = { credit_ready: boolean; available_credit_minor: number; required_minor: number; effective_minor: number; pending_minor: number; unallocated_minor: number; legacy_pending: boolean };
export type CollateralQuote = { security: SecuritySummary; valuation_minor: number; covered_minor: number; required_minor: number; target_minor: number; shortfall_minor: number; can_submit: boolean };
export type RepaymentRisk = { status: "adequate" | "insufficient" | "unknown" | "unavailable"; days: number; estimated_capacity_minor: number; total_due_minor: number; token?: string };
export type CaseDetail = { borrower_character_name?: string; can_review_collateral?: boolean; security?: SecuritySummary; repayment_risk?: RepaymentRisk; case: Case; installments: Installment[]; guarantees: Guarantee[]; collateral: Collateral[]; collateral_requests?: CollateralRequest[] };
export type Character = { id: string; name: string; account_id?: string; nickname?: string; is_main?: boolean };
export type Context = { pools: Pool[]; pool_summary: PoolSummary; credit: Credit; administrator: boolean; can_manage_pool?: boolean; loan_officers?: Character[] };
export type CreditPolicy = { income_window_days: number; annual_rate_bps: number; term_months: number; debt_ratio_bps: number; score_factor_bps: number; income_weight_bps: number; asset_credit_ltv_bps: number; guarantee_cap_bps: number; collateral_cap_bps: number; borrower_limit_bps: number; stale_after_hours: number; min_income_samples: number; insufficient_income_policy: "fallback_pool" | "zero"; version: number; updated_by?: string; updated_at: string };
export type CreditEvaluation = { id: string; account_id: string; policy_version: string; score: number; total_limit_minor: number; unsecured_limit_minor: number; guarantee_limit_minor?: number; asset_support_limit_minor?: number; state: string; factor_scores: Record<string, number>; evidence: Record<string, unknown>; evidence_cutoff: string; evaluated_at: string };
const object = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null;
const contextData = (v: unknown): v is Context => object(v) && Array.isArray(v.pools) && object(v.credit) && typeof v.administrator === "boolean";
const casesData = (v: unknown): v is { items: Case[] } => object(v) && Array.isArray(v.items);
export const context = (signal?: AbortSignal) => getData("/api/v1/loan/context", contextData, signal);
export const cases = (signal?: AbortSignal) => getData("/api/v1/loan/cases", casesData, signal);
const detailData = (v: unknown): v is CaseDetail => object(v) && object(v.case) && (v.borrower_character_name === undefined || typeof v.borrower_character_name === "string") && Array.isArray(v.guarantees) && Array.isArray(v.collateral);
export const detail = (id: string, signal?: AbortSignal) => getData(`/api/v1/loan/cases/${encodeURIComponent(id)}`, detailData, signal);
const contributionsData = (v: unknown): v is { items: Contribution[] } => object(v) && Array.isArray(v.items);
export const contributions = (signal?: AbortSignal) => getData("/api/v1/loan/contributions", contributionsData, signal);
const guaranteesData = (v: unknown): v is { items: Guarantee[] } => object(v) && Array.isArray(v.items);
export const guarantees = (signal?: AbortSignal) => getData("/api/v1/loan/guarantees", guaranteesData, signal);
const guaranteeCandidatesData = (v: unknown): v is { items: Character[] } => object(v) && Array.isArray(v.items);
export const guaranteeCandidates = (signal?: AbortSignal) => getData("/api/v1/loan/guarantees/candidates", guaranteeCandidatesData, signal);
const policyData = (v: unknown): v is { policy: CreditPolicy; can_manage: boolean } => object(v) && object(v.policy) && typeof v.can_manage === "boolean";
export const policy = (signal?: AbortSignal) => getData("/api/v1/loan/settings/policy", policyData, signal);
const evaluationsData = (v: unknown): v is { items: CreditEvaluation[] } => object(v) && Array.isArray(v.items);
export const evaluations = (signal?: AbortSignal) => getData("/api/v1/loan/evaluations", evaluationsData, signal);
export class LoanWriteError extends APIError {
  readonly code?: string;

  constructor(message: string, status: number, requestId?: string, code?: string) {
    super(message, status, requestId);
    this.code = code;
  }
}

async function mutate<T>(
  csrf: string,
  path: string,
  method: "POST" | "PUT",
  body: Record<string, unknown>,
  fallback: string,
  response: "object" | "receipt" = "object",
): Promise<T> {
  const r = await apiFetch(path, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
    body: JSON.stringify(body),
  });
  const payload = await r.json().catch(() => null);
  const requestId = typeof payload?.request_id === "string"
    ? payload.request_id
    : r.headers.get("X-Request-ID") ?? undefined;
  if (!r.ok) {
    const error = payload?.error;
    throw new LoanWriteError(
      typeof error?.message === "string" && error.message ? error.message : fallback,
      r.status,
      requestId,
      typeof error?.code === "string" ? error.code : undefined,
    );
  }
  const data = payload?.data;
  if (!object(data) || Array.isArray(data) ||
      (response === "receipt" && (typeof data.id !== "string" || !/^[1-9]\d*$/.test(data.id)))) {
    throw new LoanWriteError(msg("响应格式异常，请刷新核对结果"), r.status, requestId);
  }
  return data as T;
}

export async function verifyPayment(
  csrf: string, caseId: string, version: number, kind: PaymentKind, owner: Owner, match: PaymentMatch,
) {
  const body = paymentInput(kind, version, owner, match);
  if (!body) throw new LoanWriteError(msg("合同信息异常"), 400);
  const receipt = await mutate<Record<string, unknown>>(
    csrf, `/api/v1/loan/cases/${encodeURIComponent(caseId)}/payments`, "POST", body, msg("合同核验失败"),
  );
  if (!confirmedPayment(receipt, caseId, kind, owner, match))
    throw new LoanWriteError(msg("响应格式异常，请刷新核对结果"), 200);
}

export async function createApplication(csrf: string, body: Record<string, unknown>) {
  return mutate<Case>(csrf, "/api/v1/loan/applications", "POST", body, "贷款申请失败", "receipt");
}
export const createContribution = (csrf: string, body: Record<string, unknown>) =>
  mutate<Contribution>(csrf, "/api/v1/loan/contributions", "POST", body, "出借额度提交失败", "receipt");
export const cancelApplication = (csrf: string, id: string, version: number) => mutate<Case>(csrf, `/api/v1/loan/cases/${encodeURIComponent(id)}/cancel`, "POST", { version }, msg("撤销申请失败"));
export const cancelContribution = (csrf: string, id: string, body: Record<string, unknown>) => mutate<Contribution>(csrf, `/api/v1/loan/contributions/${encodeURIComponent(id)}/cancel`, "POST", body, "出借额度取消失败");
export const addAdminFunding = (csrf: string, body: Record<string, unknown>) => mutate<PoolSummary>(csrf, "/api/v1/loan/settings/funding", "POST", body, "管理员入池资金登记失败");
export const updatePolicy = (csrf: string, body: Record<string, unknown>) => mutate<CreditPolicy>(csrf, "/api/v1/loan/settings/policy", "POST", body, "风控设置保存失败");
export async function review(csrf: string, id: string, body: { state: "approved" | "rejected"; version: number; note?: string; risk_acknowledgement?: string }) {
  return mutate<Case>(csrf, `/api/v1/loan/cases/${encodeURIComponent(id)}/review`, "POST", body, "贷款审核失败", "receipt");
}
export const revertReview = (csrf: string, id: string, body: {version: number; note: string; confirmed_not_disbursed: boolean}) => mutate<Case>(csrf, `/api/v1/loan/cases/${encodeURIComponent(id)}/revert-review`, "POST", body, "贷款审核失败");
export const createGuarantee = (csrf: string, id: string, body: Record<string, unknown>) => mutate<Guarantee>(csrf, `/api/v1/loan/cases/${encodeURIComponent(id)}/guarantees`, "POST", body, "担保邀请失败");
export const decideGuarantee = (csrf: string, id: string, body: Record<string, unknown>) => mutate<Guarantee>(csrf, `/api/v1/loan/guarantees/${encodeURIComponent(id)}/decision`, "POST", body, "担保决定失败");
export const createCollateral = (csrf: string, id: string, body: Record<string, unknown>) => mutate<Collateral>(csrf, `/api/v1/loan/cases/${encodeURIComponent(id)}/collateral`, "POST", body, "抵押登记失败");
export const decideCollateral = (csrf: string, id: string, body: Record<string, unknown>) => mutate<Collateral>(csrf, `/api/v1/loan/collateral/${encodeURIComponent(id)}/decision`, "POST", body, "抵押审批失败");

export const collateralAssets = (caseID: string, characterID: string, signal?: AbortSignal) => getData(`/api/v1/loan/cases/${encodeURIComponent(caseID)}/collateral-assets?character_id=${encodeURIComponent(characterID)}`, (v): v is AssetCatalog => object(v) && Array.isArray(v.items) && typeof v.observed_at === "string", signal);
export const createCollateralRequest = (csrf: string, caseID: string, body: { character_id: string; recipient_character_id: string; coverage_minor?: number; allocation_minor?: number; items: { item_id: string; quantity: string }[] }) => mutate<CollateralRequest>(csrf, `/api/v1/loan/cases/${encodeURIComponent(caseID)}/collateral-requests`, "POST", body, msg("保存抵押物失败"));
export const cancelCollateralRequest = (csrf: string, id: string, version: number) => mutate<CollateralRequest>(csrf, `/api/v1/loan/collateral-requests/${encodeURIComponent(id)}/cancel`, "POST", { version }, msg("取消抵押物失败"));

export const quoteCollateral = (csrf: string, caseID: string, body: { character_id: string; recipient_character_id: string; allocation_minor?: number; items: { item_id: string; quantity: string }[] }) => mutate<CollateralQuote>(csrf, `/api/v1/loan/cases/${encodeURIComponent(caseID)}/collateral-quote`, "POST", body, msg("抵押估值失败"));

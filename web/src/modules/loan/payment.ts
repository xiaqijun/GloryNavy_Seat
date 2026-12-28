import type { Contract, Owner } from "@/modules/eve/contracts-api";
import type { CaseDetail, Character } from "./api";

export type PaymentKind = "disbursement" | "repayment";
type Payment = {
  kind: PaymentKind;
  contract_id: string;
  expected_minor: number;
};
export type PaymentDetail = CaseDetail & {
  can_disburse?: boolean;
  can_repay?: boolean;
  repayment_not_before?: string;
  payment_officer_unavailable?: boolean;
  payment_officers?: Character[];
  payments?: Payment[];
};

const validAmount = (amount: number) =>
  Number.isSafeInteger(amount) && amount > 0 && amount <= 9007199254740900;
export const paymentId = (id: string) =>
  typeof id === "string" && /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));

export function paymentKind(detail: PaymentDetail, user: string): PaymentKind | undefined {
  const c = detail.case;
  if (!user || !c.borrower_account_id || !paymentId(c.id) || !paymentId(c.borrower_character_id) ||
      !Number.isSafeInteger(c.version) || c.version < 1) return;
  if (c.state === "approved" && c.borrower_account_id !== user && detail.can_disburse === true)
    return "disbursement";
  if ((c.state === "active" || c.state === "defaulted") && detail.can_repay === true)
    return "repayment";
}

export function paymentLimit(detail: PaymentDetail, kind: PaymentKind) {
  if (kind === "disbursement")
    return validAmount(detail.case.principal_minor) ? detail.case.principal_minor : 0;
  const rows = detail.installments;
  if (!Array.isArray(rows) || !rows.length) return 0;
  let due = 0;
  for (const row of rows) {
    const { principal_minor: p, interest_minor: i, paid_principal_minor: paid, paid_interest_minor: paidI } = row;
    if (![p, i, paid, paidI].every(n => Number.isSafeInteger(n) && n >= 0) || paid > p || paidI > i) return 0;
    due += p - paid + (i - paidI);
  }
  return validAmount(due) ? due : 0;
}

// ESI decimal strings can include an exponent. Do not round a fraction of a cent.
function cents(value: string | null) {
  if (value === null || value.length > 64) return null;
  const m = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(value);
  if (!m) return null;
  const shift = 2 + Number(m[3] ?? 0) - (m[2]?.length ?? 0);
  if (Math.abs(shift) > 64) return null;
  const digits = BigInt(m[1] + (m[2] ?? ""));
  const unit = 10n ** BigInt(Math.abs(shift));
  if (shift < 0 && digits % unit !== 0n) return null;
  const amount = Number(shift < 0 ? digits / unit : digits * unit);
  return Number.isSafeInteger(amount) ? amount : null;
}

export function matchPayment(
  detail: PaymentDetail, kind: PaymentKind, contract: Contract, officers: Character[],
) {
  if (!paymentId(contract.id) || contract.for_corporation || contract.type !== "item_exchange" ||
      contract.status !== "finished" || contract.title.trim().toUpperCase().startsWith("GNV-LOAN-DEPOSIT-") ||
      detail.payments?.some(p => p.contract_id === contract.id)) return;
  const completed = Date.parse(contract.date_completed);
  const created = Date.parse(detail.case.created_at);
  if (!Number.isFinite(created) || !Number.isFinite(completed) ||
      completed < Math.floor(created / 1000) * 1000 || completed > Date.now()) return;
  // Relative terms can start at verification, after the in-game disbursement.
  // Prefer the contract-derived bound and leave legacy responses to the API.
  if (kind === "repayment" && detail.repayment_not_before !== undefined) {
    const bound = Date.parse(detail.repayment_not_before);
    if (!Number.isFinite(bound) || completed < bound) return;
  }
  const price = cents(contract.price), reward = cents(contract.reward);
  const amount = price === 0 ? reward : reward === 0 ? price : null;
  if (amount === null || !validAmount(amount)) return;
  const [from, to] = price === 0 ? [contract.issuer, contract.acceptor] : [contract.acceptor, contract.issuer];
  const [borrower, officer] = kind === "disbursement" ? [to, from] : [from, to];
  const limit = paymentLimit(detail, kind);
  if (borrower.id !== detail.case.borrower_character_id || from.id === to.id ||
      !officers.some(o => o.id === officer.id && o.account_id !== detail.case.borrower_account_id) ||
      (kind === "disbursement" ? amount !== limit : amount > limit)) return;
  return { from, to, amount, contract };
}

export type PaymentMatch = NonNullable<ReturnType<typeof matchPayment>>;
export function paymentInput(kind: PaymentKind, version: number, owner: Owner, match: PaymentMatch) {
  if (!paymentId(owner.id) || !paymentId(match.contract.id) || !validAmount(match.amount) ||
      !Number.isSafeInteger(version) || version < 1) return;
  return {
    version, kind, contract_kind: owner.kind, contract_owner_id: Number(owner.id),
    contract_id: Number(match.contract.id),
    ...(kind === "repayment" ? { expected_minor: match.amount } : {}),
  };
}

export function confirmedPayment(
  data: Record<string, unknown>, caseId: string, kind: PaymentKind, owner: Owner, match: PaymentMatch,
) {
  return typeof data.id === "string" && paymentId(data.id) && data.state === "verified" &&
    data.case_id === caseId && data.kind === kind && data.expected_minor === match.amount &&
    data.contract_kind === owner.kind && data.contract_owner_id === owner.id &&
    data.contract_id === match.contract.id && data.recipient_character_id === match.to.id;
}

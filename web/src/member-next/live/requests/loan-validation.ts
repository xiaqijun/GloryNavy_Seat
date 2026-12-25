import type {
  AssetCatalog,
  AssetChoice,
  CollateralQuote,
  Guarantee,
  Pool,
} from "@/modules/loan/api";
import { LoanWriteError } from "@/modules/loan/api";
import { msg } from "@/lib/i18n";

// Older servers did not include the parent state on invitations. New snapshots
// must never leave an actionable confirmation open when the parent has closed.
export function canAnswerInvitation(
  invitation: Guarantee & { case_state?: string },
  user: string,
) {
  return (
    invitation.state === "invited" &&
    invitation.guarantor_account_id === user &&
    invitation.borrower_account_id !== user &&
    (invitation.case_state === undefined ||
      invitation.case_state === "submitted" ||
      invitation.case_state === "awaiting_acceptance")
  );
}

export function poolIssue(pool: Pool, user: string) {
  if (pool.lender_kind === "personal" && pool.lender_user_id === user)
    return msg("统一贷款池暂不可用");
  const cfg = pool.config;
  return [cfg?.max_installments, cfg?.min_principal_minor].every(
    (n) => Number.isSafeInteger(n) && Number(n) > 0,
  )
    ? ""
    : msg("统一贷款池暂不可用");
}

// Loan creation endpoints do not accept a request_key. A lost response cannot
// be retried safely without consulting the account's request list first.
export async function submitNewLoan(
  write: () => Promise<{ id: string }>,
  unknown: () => void,
): Promise<{ id: string }> {
  let failure: LoanWriteError | undefined;
  try {
    const record = await write();
    if (typeof record?.id === "string" && /^[1-9]\d*$/.test(record.id))
      return record;
  } catch (e) {
    if (e instanceof LoanWriteError) {
      // A response from a gateway or a timeout does not prove the write failed.
      if (e.code && e.status >= 400 && e.status < 500 && e.status !== 408)
        throw e;
      failure = e;
    }
  }
  unknown();
  const message = msg("提交结果未知，请先刷新记录核对");
  if (failure)
    throw new LoanWriteError(message, failure.status, failure.requestId, failure.code);
  throw new Error(message);
}

export const maxCollateralItems = 500;

export function validAssetCatalog(catalog: AssetCatalog, character: string) {
  const seen = new Set<string>();
  return (
    catalog?.character_id === character &&
    Array.isArray(catalog.items) &&
    catalog.items.every((a) => {
      if (!a || seen.has(a.item_id)) return false;
      seen.add(a.item_id);
      // Asset IDs can exceed JS's safe integer range. Keep IDs as decimal strings.
      return (
        [a.item_id, a.type_id, a.quantity, a.location_id].every(
          (v) => typeof v === "string" && /^[1-9]\d*$/.test(v),
        ) &&
        typeof a.available === "string" &&
        /^(0|[1-9]\d*)$/.test(a.available) &&
        Number(a.available) <= Number(a.quantity) &&
        Array.isArray(a.items) &&
        a.items.length > 0 &&
        a.items.every((v) => !!v && typeof v === "object")
      );
    })
  );
}

export function collateralLines(picked: AssetChoice[]) {
  return picked.reduce((n, v) => n + v.items.length, 0);
}

export function validQuoteData(quote: CollateralQuote) {
  return (
    typeof quote?.can_submit === "boolean" &&
    typeof quote.security?.credit_ready === "boolean" &&
    typeof quote.security.legacy_pending === "boolean" &&
    [
      quote.valuation_minor,
      quote.covered_minor,
      quote.required_minor,
      quote.target_minor,
      quote.shortfall_minor,
    ].every((n) => Number.isSafeInteger(n) && n >= 0)
  );
}

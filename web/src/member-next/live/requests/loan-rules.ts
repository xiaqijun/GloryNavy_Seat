import { getLocale, msg } from "@/lib/i18n";
import type { Contract } from "@/modules/eve/contracts-api";
import type { CollateralRequest, Contribution, Pool } from "@/modules/loan/api";
import {
  repaymentDateBound,
  repaymentInput,
  type RepaymentChoice,
} from "@/modules/loan/repayment-model";

export type FundingCorp = { id: string; name: string };
export const validId = (id: string) =>
  /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));

// Never derive the available balance from the nominal credit limit.
export function availableGap(
  principal: number | null,
  available: number | null,
) {
  return principal === null ||
    available === null ||
    !Number.isSafeInteger(available) ||
    available < 0
    ? null
    : Math.max(0, principal - available);
}
export function minorText(minor: number, grouped = false) {
  if (!Number.isSafeInteger(minor) || minor < 0) return "—";
  const whole = Math.floor(minor / 100);
  const fraction = (minor % 100).toString().padStart(2, "0").replace(/0+$/, "");
  return (
    (grouped ? whole.toLocaleString(getLocale()) : String(whole)) +
    (fraction ? "." + fraction : "")
  );
}
export const money = (minor: number) => minorText(minor, true) + " ISK";
export function scheduleIssue(
  choice: RepaymentChoice,
  pool: Pool,
  now = new Date(),
) {
  const config = pool.config;
  const max = Math.min(120, Number(config?.max_installments) || 120);
  const term = repaymentInput(choice);
  if (choice.mode === "date") {
    if (
      !choice.date ||
      choice.date < repaymentDateBound(1, now) ||
      choice.date > repaymentDateBound(365, now)
    )
      return msg("请选择未来 365 天内的还款日期");
  } else if (choice.mode === "installments") {
    if (![1, 3, 7, 14, 30].includes(term.interval_days))
      return msg("间隔天数") + " · 1 / 3 / 7 / 14 / 30";
    if (
      !Number.isInteger(term.installment_count) ||
      term.installment_count < 2 ||
      term.installment_count > max
    )
      return max < 2
        ? msg("该资金池不支持分期")
        : msg("请输入 2 至 {0} 的整数期数", max);
  } else if (
    !Number.isInteger(term.interval_days) ||
    term.interval_days < 1 ||
    term.interval_days > 365
  )
    return msg("借款天数应为 1 至 365 天");
  return "";
}

export function mayCancelFunding(
  record: Contribution,
  user: string,
  corporations: FundingCorp[],
) {
  return (
    record.account_id === user &&
    record.state === "pending" &&
    (record.lender_kind === "personal" ||
      (record.lender_kind === "corporation" &&
        corporations.some((c) => c.id === record.corporation_id)))
  );
}

// Limit the picker to the handoff direction. The loan API checks contract items,
// prior use, frozen coverage and the authoritative market valuation again.
export function matchesHandoff(contract: Contract, request: CollateralRequest) {
  return (
    validId(contract.id) &&
    !contract.for_corporation &&
    contract.type === "item_exchange" &&
    contract.status === "finished" &&
    contract.issuer.id === request.source_character_id &&
    contract.acceptor.id === request.recipient_character_id &&
    contract.price !== null &&
    Number(contract.price) === 0 &&
    contract.reward !== null &&
    Number(contract.reward) === 0 &&
    Date.parse(contract.date_completed) >=
      Math.floor(Date.parse(request.created_at) / 1000) * 1000
  );
}

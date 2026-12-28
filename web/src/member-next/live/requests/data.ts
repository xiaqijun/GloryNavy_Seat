import { useQuery } from "@tanstack/react-query";
import { getData } from "@/lib/http";
import { msg } from "@/lib/i18n";
import { caseLabel, isCase, type Case as Welfare } from "@/modules/welfare/api";
import { capitalAmount } from "@/modules/welfare/capital-api";
import { isContractCheck, type ContractCheck } from "@/modules/welfare/contract-check";
import { getOrders, type Order } from "@/modules/exchange/rewards-api";
import { getCharacters } from "@/modules/identity";
import type { Case, Guarantee, Contribution } from "@/modules/loan/api";
import type { MemberNavigation } from "../../navigation";
import type { AccountAccess } from "@/modules/access/api";
import {
  applicant,
  system,
  phase,
  ticketPhase,
  money,
  type Kind,
  type Ticket,
  type Entry,
  type State,
} from "./model";

export type Loan = Case & {
  updated_at: string;
  borrower_character_name?: string;
  security_gap_minor: number | null;
  security_pending: boolean;
  collateral_pending: boolean;
};
export type Deposit = Contribution & { updated_at: string };
export type Invitation = Guarantee & {
  case_state?: string;
  created_at: string;
  updated_at: string;
  borrower_character_name?: string;
};
type Loans = {
  cases: Loan[];
  contributions: Deposit[];
  guarantees: Invitation[];
  next_before: string;
  available_credit_minor: number | null;
  lender_corporations: string[];
};
type History = {
  state?: string;
  payment_status?: string;
  case_id: string;
  action: string;
  note: string;
  mine: boolean;
  created_at: string;
};
type Batch = {
  contract_check?: ContractCheck;
  contract_recipient_id?: string;
  id: string;
  source: "exchange" | "welfare";
  reference: string;
  status: string;
};
type Benefits = {
  items: Welfare[];
  history: History[];
  batches: Batch[];
  next_cursor: string;
};
const obj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object";
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[1-9]\d*$/.test(v);
const date = (v: unknown) =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
const sum = (v: unknown) =>
  v === null || (Number.isSafeInteger(v) && Number(v) >= 0);
const record = (v: unknown): v is Record<string, unknown> =>
  obj(v) &&
  id(v.id) &&
  date(v.created_at) &&
  date(v.updated_at) &&
  Number.isSafeInteger(v.version) &&
  typeof v.state === "string";
export const validLoans =
  (user: string) =>
  (v: unknown): v is Loans =>
    obj(v) &&
    Array.isArray(v.cases) &&
    v.cases.every(
      (c) =>
        record(c) &&
        c.borrower_account_id === user &&
        id(c.borrower_character_id) &&
        typeof c.public_id === "string" &&
        Number.isSafeInteger(c.principal_minor) &&
        sum(c.security_gap_minor) &&
        typeof c.security_pending === "boolean" &&
        typeof c.collateral_pending === "boolean",
    ) &&
    Array.isArray(v.contributions) &&
    v.contributions.every(
      (c) =>
        record(c) &&
        c.account_id === user &&
        Number.isSafeInteger(c.amount_minor),
    ) &&
    Array.isArray(v.guarantees) &&
    v.guarantees.every(
      (c) =>
        record(c) &&
        c.guarantor_account_id === user &&
        id(c.case_id) &&
        (c.case_state === undefined || typeof c.case_state === "string") &&
        Number.isSafeInteger(c.amount_minor),
    ) &&
    typeof v.next_before === "string" &&
    sum(v.available_credit_minor) &&
    Array.isArray(v.lender_corporations) &&
    v.lender_corporations.every(id);
export const validBenefits =
  (user: string) =>
  (v: unknown): v is Benefits =>
    obj(v) &&
    Array.isArray(v.items) &&
    v.items.every(
      (r) =>
        isCase(r) &&
        r.account_id === user &&
        r.kind !== "grant" &&
        date(r.created_at) &&
        date(r.updated_at),
    ) &&
    Array.isArray(v.history) &&
    v.history.every(
      (h) =>
        obj(h) &&
        id(h.case_id) &&
        typeof h.action === "string" &&
        (h.state === undefined || typeof h.state === "string") &&
        (h.payment_status === undefined ||
          typeof h.payment_status === "string") &&
        typeof h.note === "string" &&
        typeof h.mine === "boolean" &&
        date(h.created_at),
    ) &&
    Array.isArray(v.batches) &&
    v.batches.every(
      (b) =>
        obj(b) &&
        id(b.id) &&
        (b.source === "welfare" || b.source === "exchange") &&
        typeof b.reference === "string" &&
        (b.contract_check === undefined || isContractCheck(b.contract_check)) &&
        (b.contract_recipient_id === undefined || id(b.contract_recipient_id)) &&
        typeof b.status === "string",
    ) &&
    (v.next_cursor === "" || id(v.next_cursor));

// A half-read source must never be mistaken for a complete task count.
export async function pages<T>(
  read: (before: string) => Promise<T>,
  next: (v: T) => string,
  signal: AbortSignal,
) {
  const seen = new Set<string>();
  const result: T[] = [];
  let cursor = "";
  do {
    signal.throwIfAborted();
    if (seen.has(cursor)) throw new Error(msg("分页异常，请重试"));
    seen.add(cursor);
    const part = await read(cursor);
    result.push(part);
    cursor = next(part);
  } while (cursor);
  return result;
}
const events: Record<string, string> = {
  apply: msg("提交申请"),
  resubmit: msg("补充材料"),
  information: msg("要求补充"),
  external: phase.external[0],
  reject: phase.rejected[0],
  approve: msg("已批准"),
  cancel: phase.withdrawn[0],
  request_cancel: msg("申请取消"),
  approve_cancel: phase.cancelled[0],
  reject_cancel: msg("拒绝取消"),
  revert_approval: msg("审批回退"),
  revert_cancel_review: msg("取消审批回退"),
  appraise: msg("核价"),
  complete: phase.closed[0],
  link_delivery: msg("关联合同"),
  execute: msg("开始发放"),
  reverse: phase.reversed[0],
  release_coins: msg("果壳币到账"),
};
export function delivery(status?: string): State {
  if (status === "awaiting_acceptance") return "claim";
  if (
    [
      "multiple_contracts",
      "contract_mismatch",
      "contract_cancelled",
      "contract_rejected",
      "contract_failed",
      "contract_deleted",
      "mismatch",
      "issuer_unverified",
      "contract_claimed",
      "contract_unavailable",
      "evidence_unavailable",
      "snapshot_required",
      "coins_review_required",
    ].includes(status ?? "")
  )
    return "blocked";
  return "payout";
}
function memberDelivery(group: Batch | undefined, individual?: string): State {
  if (!group) return delivery(individual);
  if (group.status === "waiting_contract") return "payout";
  return group.status === "awaiting_acceptance" ? "claim" : "blocked";
}
function benefitKind(r: Welfare): Kind {
  if (["srp", "solo", "titan", "supercarrier"].includes(r.kind))
    return r.kind as Kind;
  if (r.kind === "alliance") return "srp";
  if (r.kind === "capital") return "supercarrier";
  return r.kind.startsWith("activity") ? "activity" : "growth";
}
const benefitStates: Record<string, State> = {
  submitted: "review",
  information: "info",
  external: "external",
  completed: "closed",
  rejected: "rejected",
  cancel_requested: "cancel",
  cancelled: "cancelled",
  reversed: "reversed",
};
const when = (s: string) => Date.parse(s);
function history(
  created: number,
  updated: number,
  state: State,
  first: string,
  by = applicant,
  note?: string,
): Entry[] {
  const entries: Entry[] = [{ at: created, by, title: first, note }];
  if (updated > created)
    entries.unshift({ at: updated, title: phase[state][0], by: system });
  return entries;
}
function benefit(v: Welfare, logs: Entry[], group?: Batch): Ticket {
  const d = v.detail;
  const kind = benefitKind(v);
  const created = when(v.created_at),
    updated = when(v.updated_at);
  const state =
    v.state === "approved" || v.state === "executing"
      ? memberDelivery(group, d.payment_status)
      : v.state === "cancelled" && logs.some((l) => l.action === "cancel")
        ? "withdrawn"
        : (benefitStates[v.state] ?? "unknown");
  const capital = ["supercarrier", "titan"].includes(v.kind);
  const amount = (capital && d.rule ? capitalAmount(v) : v.award_minor) / 100;
  const hint =
    capital && !v.award_minor && amount > 0
      ? msg("预计 {0}", money(amount))
      : undefined;
  const title = caseLabel(v);
  const rewards = d.rewards;
  const items = [...(rewards?.fittings ?? []), ...(rewards?.items ?? [])].map(
    (item) =>
      (item.name ||
        ("type_id" in item ? "#" + item.type_id : "#" + item.fitting_id)) +
      " × " +
      item.quantity,
  );
  if (rewards?.coins_minor)
    items.push(msg("{0} 果壳币", rewards.coins_minor / 100));
  if (rewards?.isk_minor) items.push(money(rewards.isk_minor / 100));
  return {
    source: "welfare",
    data: v,
    key: "welfare-" + v.id,
    id: v.id,
    kind,
    created,
    updated,
    state,
    title: v.kind === "alliance" || v.kind === "capital" ? title : undefined,
    pilot: d.character_name || d.character_id || "—",
    reference: v.reference,
    batch: group?.reference,
    batchStatus: group?.status,
    contractRecipientId: group?.contract_recipient_id,
    contractCheck: group?.status === "waiting_contract" ? group.contract_check : undefined,
    item:
      d.loss_evidence?.ship_name ||
      items.join(" · ") ||
      (capital && d.purchase ? "#" + d.purchase.id : title),
    amount,
    hint,
    logs: logs.length
      ? logs
      : history(
          created,
          updated,
          state,
          events.apply,
          applicant,
          d.description,
        ),
  };
}
function order(v: Order, group?: Batch): Ticket {
  const created = when(v.created_at),
    updated = Math.max(
      created,
      Date.parse(v.delivery?.checked_at ?? "") || created,
    );
  const state =
    v.state === "fulfilled"
      ? "closed"
      : v.state === "cancelled"
        ? "cancelled"
        : v.state === "cancel_requested"
          ? "cancel"
          : memberDelivery(group, v.delivery?.status);
  return {
    source: "exchange",
    data: v,
    key: "exchange-" + v.id,
    id: v.id,
    kind: "exchange",
    reference: v.reference,
    batch: group?.reference,
    batchStatus: group?.status,
    contractRecipientId: group?.contract_recipient_id,
    contractCheck: group?.status === "waiting_contract" ? group.contract_check : undefined,
    state,
    created,
    updated,
    pilot: v.recipient_name || v.recipient_id,
    item: v.name + " × " + (v.units ?? 1),
    amount: 0,
    logs: history(created, updated, state, msg("提交兑换")),
  };
}

export function loanState(v: Loan): State {
  if (v.state === "approved" && v.collateral_pending) return "pledge";
  if (["submitted", "awaiting_acceptance"].includes(v.state)) {
    if (v.collateral_pending) return "pledge";
    if (v.security_gap_minor !== null && v.security_gap_minor > 0)
      return "secure";
    if (v.security_pending) return "securing";
    return v.security_gap_minor === null ? "unknown" : "review";
  }
  const states: Record<string, State> = {
    approved: "funding",
    funding: "funding",
    active: "active",
    settled: "settled",
    rejected: "rejected",
    cancel_requested: "cancel",
    cancelled: "withdrawn",
    defaulted: "overdue",
    disputed: "blocked",
  };
  return states[v.state] ?? "unknown";
}
function invitationState(v: Invitation, fallback: State): State {
  if (v.state !== "invited" && v.state !== "accepted") return fallback;
  switch (v.case_state) {
    case "submitted":
    case "awaiting_acceptance":
      return fallback;
    case "rejected":
    case "cancelled":
    case "settled":
      return v.case_state;
    default:
      return v.state === "invited" ? "unknown" : fallback;
  }
}
function finance(part: Loans) {
  const result: Ticket[] = [];
  for (const v of part.cases) {
    const created = when(v.created_at),
      updated = when(v.updated_at),
      state = loanState(v);
    result.push({
      source: "loan",
      data: v,
      key: "loan-" + v.id,
      id: v.id,
      kind: "loan",
      reference: v.public_id,
      pilot: v.borrower_character_name || v.borrower_character_id,
      item: v.pool_name,
      amount: v.principal_minor / 100,
      state,
      created,
      updated,
      logs: history(created, updated, state, events.apply),
    });
  }
  for (const v of part.contributions) {
    const created = when(v.created_at),
      updated = when(v.updated_at),
      state =
        v.state === "funded"
          ? "closed"
          : v.state === "pending"
            ? "verify"
            : "cancelled";
    result.push({
      source: "contribution",
      data: v,
      key: "contribution-" + v.id,
      id: v.id,
      kind: "contribution",
      pilot: v.source_character_name || v.source_character_id || "—",
      item: v.contract_id || "",
      amount: v.amount_minor / 100,
      state,
      created,
      updated,
      logs: history(created, updated, state, msg("提交出借")),
    });
  }
  const invitations: Record<string, State> = {
    invited: "invite",
    accepted: "accepted",
    active: "accepted",
    rejected: "declined",
    released: "released",
    called: "overdue",
    disputed: "blocked",
  };
  for (const v of part.guarantees) {
    const created = when(v.created_at),
      updated = when(v.updated_at),
      state = invitationState(v, invitations[v.state] ?? "unknown");
    const author = v.borrower_character_name || v.borrower_character_id || "—";
    result.push({
      source: "guarantee",
      data: v,
      key: "guarantee-" + v.id,
      id: v.id,
      kind: "loan",
      author,
      reference: v.case_public_id,
      pilot:
        v.guarantor_character_name ||
        (id(v.guarantor_character_id) ? v.guarantor_character_id : "—"),
      item: v.case_id,
      amount: v.amount_minor / 100,
      state,
      created,
      updated,
      logs: history(created, updated, state, msg("发起担保邀请"), author),
    });
  }
  return result;
}
function eventTitle(h: History) {
  if (h.action === "delivery_check") {
    if (h.state === "completed" || h.payment_status === "finished")
      return phase.closed[0];
    if (h.payment_status) return phase[delivery(h.payment_status)][0];
  }
  return events[h.action] || msg("状态更新");
}
export function project(benefits: Benefits[], orders: Order[], loans: Loans[]) {
  const groups = new Map<string, Batch>();
  const records = new Map<string, Entry[]>();
  for (const page of benefits) {
    for (const b of page.batches) {
      const key = b.source + "-" + b.id;
      if (!groups.has(key)) groups.set(key, b);
    }
    for (const h of page.history) {
      const set = records.get(h.case_id) ?? [];
      set.push({
        action: h.action,
        at: when(h.created_at),
        by:
          h.action === "delivery_check"
            ? system
            : h.mine
              ? applicant
              : msg("经办方"),
        title: eventTitle(h),
        note: h.note,
      });
      records.set(h.case_id, set);
    }
  }
  const rows = new Map<string, Ticket>();
  for (const v of benefits.flatMap((p) => p.items)) {
    const r = benefit(
      v,
      records.get(v.id) ?? [],
      groups.get("welfare-" + v.id),
    );
    rows.set(r.key, r);
  }
  for (const v of orders) {
    const r = order(v, groups.get("exchange-" + v.id));
    rows.set(r.key, r);
  }
  for (const r of loans.flatMap(finance)) rows.set(r.key, r);
  return [...rows.values()];
}
export function pathFor(k: Kind) {
  return k === "exchange"
    ? "/exchange"
    : k === "loan" || k === "contribution"
      ? "/loans"
      : "/welfare";
}
// Keep the raw page in the shared cache. Only the request list needs an
// array of pages, while the orders panel and exchange screen read one page.
export function memberOrdersFirstPage(user: string) {
  return {
    queryKey: ["exchange", "orders", user, false, ""] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) => getOrders(false, "", signal),
  };
}

function memberBenefits(user: string, recent: boolean) {
  return {
    queryKey: ["requests", user, recent ? "recent" : "all", "welfare"] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      pages(
        (before) =>
          getData(
            "/api/v1/welfare/requests" +
              (recent ? "?summary=1" : before ? "?before=" + before : ""),
            validBenefits(user),
            signal,
          ),
        (p) => (recent ? "" : p.next_cursor),
        signal,
      ),
  };
}

// The requests panel already polls the member summary. A reviewer without that
// panel needs it only when a visible order might belong to a merged contract.
export function recentOrderBenefits(user: string, scope: "off" | "shared" | "own", orders: Order[]) {
  return {
    ...memberBenefits(user, true),
    enabled: scope === "own" && orders.some((r) =>
      r.state === "pending" && !r.can_withdraw && (!r.delivery?.status || r.delivery.status === "waiting_contract")
    ),
    retry: false,
    refetchInterval: 60000,
  };
}

export function recentOrderPhase(item: Order, summary?: Benefits[]) {
  const batch = summary?.[0]?.batches.find((b) => b.source === "exchange" && b.id === item.id);
  return ticketPhase(order(item, batch));
}

export function useRequestData(
  user: string,
  nav: MemberNavigation,
  access?: AccountAccess,
  recent = false,
) {
  const enabled = (p: string) => nav.byPath.has(p);
  const owner = ["requests", user, recent ? "recent" : "all"];
  const options = {
    refetchInterval: recent ? 60000 : false,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
  } as const;
  const corpMap = new Map(
    access?.characters
      .filter((c) => c.state === "ready" && id(c.corporation.id))
      .map((c) => [c.corporation.id, c.corporation.name]),
  );
  const ids = [...corpMap.keys()].sort().slice(0, 20);
  const welfare = useQuery({
    ...options,
    ...memberBenefits(user, recent),
    enabled: enabled("/welfare"),
  });
  const firstPage = memberOrdersFirstPage(user);
  const exchange = useQuery({
    ...options,
    enabled: enabled("/exchange"),
    queryKey: recent ? firstPage.queryKey : [...owner, "exchange"],
    // The workbench's orders panel already polls the shared page.
    refetchInterval: false,
    queryFn: async ({ signal }) =>
      recent
        ? firstPage.queryFn({ signal })
        : pages(
            (before) => getOrders(false, before, signal),
            (p) => p.next_cursor,
            signal,
          ),
    select: (data) => (Array.isArray(data) ? data : [data]),
  });
  const loan = useQuery({
    ...options,
    enabled: enabled("/loans"),
    queryKey: [...owner, "loan", ids],
    queryFn: ({ signal }) =>
      pages(
        (before) => {
          const q = new URLSearchParams({ limit: recent ? "10" : "100" });
          if (before) q.set("before", before);
          else for (const n of ids) q.append("lender_corporation_id", n);
          return getData(
            "/api/v1/loan/requests?" + q,
            validLoans(user),
            signal,
          );
        },
        (p) => (recent ? "" : p.next_before),
        signal,
      ),
  });
  const sources = [
    { path: "/welfare", label: msg("补损与福利"), q: welfare },
    { path: "/exchange", label: msg("奖励兑换"), q: exchange },
    { path: "/loans", label: msg("借贷"), q: loan },
  ].filter((s) => enabled(s.path));
  const first = enabled("/loans") && loan.isSuccess ? loan.data[0] : undefined;
  const rows = project(
    enabled("/welfare") && welfare.isSuccess ? welfare.data : [],
    enabled("/exchange") && exchange.isSuccess
      ? exchange.data.flatMap((p) => p.items)
      : [],
    first ? (loan.data ?? []) : [],
  );
  const characters = useQuery({
    queryKey: ["identity", "characters", user],
    queryFn: ({ signal }) => getCharacters(signal),
    enabled: rows.some((r) => !!r.contractRecipientId),
    staleTime: 30000,
    retry: false,
  });
  const names = new Map(
    (characters.isSuccess ? characters.data.characters : [])
      .filter((c) => c.status === "active")
      .map((c) => [c.id, c.name]),
  );
  return {
    rows,
    // An order alone cannot tell us whether it is already in a merged batch.
    // Wait for this visit's reads, without interrupting normal polling.
    actionsReady: (r: Ticket) => {
      if (r.source !== "exchange" && r.source !== "welfare") return true;
      if (enabled("/welfare") && !(welfare.isSuccess && welfare.isFetchedAfterMount)) return false;
      return r.source !== "exchange" || (exchange.isSuccess && exchange.isFetchedAfterMount);
    },
    lockedRecipient: (r: Ticket) => r.contractRecipientId ? names.get(r.contractRecipientId) : undefined,
    busy: sources.some((s) => s.q.isPending),
    refreshing: sources.some((s) => s.q.isFetching),
    failures: sources.filter((s) => s.q.isError),
    credit: first?.available_credit_minor ?? null,
    lenderCorporations: (first?.lender_corporations ?? [])
      .filter((i) => corpMap.has(i))
      .map((i) => ({ id: i, name: corpMap.get(i) || i })),
    loanReady: !!first,
  };
}

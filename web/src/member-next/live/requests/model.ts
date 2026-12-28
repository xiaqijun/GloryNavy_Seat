import { contractCheckLabel, inactiveContractLabel, type ContractCheck } from "@/modules/welfare/contract-check";
import {
  Crosshair,
  Gift,
  GraduationCap,
  HandCoins,
  Landmark,
  Orbit,
  PackageOpen,
  ShieldCheck,
  Ship,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import { getLocale } from "@/lib/i18n";
import type { Tone } from "@/member-next/ui";
import { msg } from "@/lib/i18n";
import type { Case as Welfare } from "@/modules/welfare/api";
import type { Order } from "@/modules/exchange/rewards-api";
import type { Loan, Invitation, Deposit } from "./data";

export type Kind =
  | "srp"
  | "solo"
  | "growth"
  | "activity"
  | "supercarrier"
  | "titan"
  | "loan"
  | "exchange"
  | "contribution";
type Style = { label: string; icon: LucideIcon; tone: Tone };
export const kinds: Record<Kind, Style> = {
  srp: { label: msg("军团补损"), icon: ShieldCheck, tone: "blue" },
  solo: { label: msg("PVP 补损"), icon: Crosshair, tone: "gold" },
  growth: {
    label: msg("成长福利"),
    icon: GraduationCap,
    tone: "mint",
  },
  activity: { label: msg("活动福利"), icon: Gift, tone: "iris" },
  supercarrier: {
    label: msg("超级航母补贴"),
    icon: Ship,
    tone: "blue",
  },
  titan: { label: msg("泰坦补贴"), icon: Orbit, tone: "gold" },
  loan: { label: msg("申请借款"), icon: Landmark, tone: "gold" },
  contribution: {
    label: msg("出借资金"),
    icon: HandCoins,
    tone: "mint",
  },
  exchange: {
    label: msg("奖励兑换"),
    icon: PackageOpen,
    tone: "iris",
  },
};
export const allKinds = Object.keys(kinds) as Kind[];
export const phase = {
  info: [msg("待补充"), "gold"],
  review: [msg("待审批"), "blue"],
  payout: [msg("待发放"), "iris"],
  claim: [msg("待领取"), "mint"],
  funding: [msg("待放款"), "iris"],
  verify: [msg("待入金核验"), "blue"],
  cancel: [msg("取消待审"), "gold"],
  closed: [msg("已完成"), "mint"],
  settled: [msg("已结清"), "mint"],
  rejected: [msg("已驳回"), "rose"],
  blocked: [msg("核验异常"), "rose"],
  withdrawn: [msg("已撤销"), "plain"],
  cancelled: [msg("已取消"), "plain"],
  secure: [msg("待补足担保"), "gold"],
  pledge: [msg("待交付抵押物"), "gold"],
  securing: [msg("担保确认中"), "blue"],
  invite: [msg("待确认"), "gold"],
  accepted: [msg("已接受"), "mint"],
  declined: [msg("已拒绝"), "plain"],
  reversed: [msg("已冲正"), "plain"],
  unknown: [msg("待核对"), "plain"],
  overdue: [msg("已逾期"), "rose"],
  external: [msg("待联盟结论"), "blue"],
  released: [msg("已解除"), "plain"],
  active: [msg("还款中"), "blue"],
} as const;
export type State = keyof typeof phase;
export type Entry = {
  action?: string;
  at: number;
  by: string;
  title: string;
  note?: string;
};

export type Original =
  | { source: "welfare"; data: Welfare }
  | { source: "exchange"; data: Order }
  | { source: "loan"; data: Loan }
  | { source: "contribution"; data: Deposit }
  | { source: "guarantee"; data: Invitation };
export type Ticket = Original & {
  key: string;
  id: string;
  kind: Kind;
  title?: string;
  state: State;
  pilot: string;
  item: string;
  amount: number;
  reference?: string;
  logs: Entry[];
  created: number;
  updated: number;
  batch?: string;
  batchStatus?: string;
  contractRecipientId?: string;
  contractCheck?: ContractCheck;
  author?: string;
  hint?: string;
};
export function ticketPhase(r: Ticket): readonly [string, Tone] {
  if (r.state === "blocked" && r.batch && r.batchStatus !== undefined) {
    const labels = new Map([
      ["contract_deleted", msg("合同已删除")],
      ["contract_cancelled", msg("合同已取消")],
      ["contract_rejected", msg("合同已拒绝")],
      ["multiple_contracts", msg("合同重复")],
      ["contract_mismatch", msg("合同内容不匹配")],
    ]);
    return [labels.get(r.batchStatus) ?? msg("交付待核对"), phase.blocked[1]];
  }
  if (r.state === "blocked" && !r.batch && r.source === "welfare") {
    const label = inactiveContractLabel(r.data.detail);
    if (label) return [label, phase.blocked[1]];
  }
  if (r.state === "payout" && r.batch && r.contractCheck) {
    const check = r.contractCheck;
    const label = contractCheckLabel("waiting_contract", check);
    if (label)
      return [label, check === "sync_error" || check === "reauthorize" ? "rose" : phase.payout[1]];
  }
  return phase[r.state];
}

export function caption(r: Ticket): Style {
  if (r.source === "guarantee")
    return { label: msg("担保邀请"), icon: UserCheck, tone: "blue" };
  return r.kind === "loan"
    ? { ...kinds.loan, label: msg("借款申请") }
    : r.title
      ? { ...kinds[r.kind], label: r.title }
      : kinds[r.kind];
}
export const stamp = (ms: number, year = false) =>
  new Intl.DateTimeFormat(getLocale(), {
    timeZone: "Asia/Shanghai",
    year: year ? "numeric" : undefined,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(ms);
export function money(n: number, full = false) {
  if (!full)
    for (const [div, unit] of [
      [1e12, "T"],
      [1e9, "B"],
      [1e6, "M"],
    ] as const) {
      if (n >= div)
        return (
          new Intl.NumberFormat(getLocale(), {
            maximumFractionDigits: 2,
          }).format(n / div) +
          unit +
          " ISK"
        );
    }
  return n.toLocaleString(getLocale()) + " ISK";
}
export const applicant = msg("我");
export const system = msg("系统");
export function mine(r: Ticket) {
  return r.source !== "guarantee";
}
export const loanKinds: Kind[] = ["loan", "contribution"];
export function toDo(r: Ticket) {
  return ["info", "claim", "secure", "invite", "pledge"].includes(r.state);
}
export function tasks(rows: Ticket[]) {
  const groups = new Set<string>();
  return rows.filter((r) => {
    if (!toDo(r)) return false;
    if (r.state !== "claim" || !r.batch) return true;
    if (groups.has(r.batch)) return false;
    groups.add(r.batch);
    return true;
  });
}
export function action(r: Ticket) {
  switch (r.state) {
    case "info":
      return msg("补材料");
    case "claim":
      return msg("查看合同");
    case "secure":
      return msg("补足担保");
    case "pledge":
      return msg("关联合同");
    case "invite":
      return msg("回应邀请");
    default:
      return msg("查看");
  }
}

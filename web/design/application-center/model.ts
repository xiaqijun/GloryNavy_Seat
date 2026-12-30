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
import { t } from "./copy";
import type { RequestData } from "./rules";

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
export type Draft = RequestData & {
  kind: Kind;
  pilot: string;
  item: string;
  amount: number;
  note: string;
  gap?: number;
  facts?: [string, string][];
};
export const pilots = ["Hajimi6", "Hajimi1", "Hajimi5"];
type Style = { label: string; icon: LucideIcon; tone: Tone };
export const kinds: Record<Kind, Style> = {
  srp: { label: t("军团补损", "Fleet SRP"), icon: ShieldCheck, tone: "blue" },
  solo: { label: t("PVP 补损", "PVP SRP"), icon: Crosshair, tone: "gold" },
  growth: {
    label: t("成长福利", "Training benefit"),
    icon: GraduationCap,
    tone: "mint",
  },
  activity: { label: t("活动福利", "Event benefit"), icon: Gift, tone: "iris" },
  supercarrier: {
    label: t("超级航母补贴", "Supercarrier subsidy"),
    icon: Ship,
    tone: "blue",
  },
  titan: { label: t("泰坦补贴", "Titan subsidy"), icon: Orbit, tone: "gold" },
  loan: { label: t("申请借款", "Borrow ISK"), icon: Landmark, tone: "gold" },
  contribution: {
    label: t("出借资金", "Lend ISK"),
    icon: HandCoins,
    tone: "mint",
  },
  exchange: {
    label: t("奖励兑换", "Redeem reward"),
    icon: PackageOpen,
    tone: "iris",
  },
};
export const allKinds = Object.keys(kinds) as Kind[];
export const phase = {
  info: [t("待补充", "More info"), "gold"],
  review: [t("待审批", "In review"), "blue"],
  payout: [t("待发放", "In queue"), "iris"],
  claim: [t("待领取", "To collect"), "mint"],
  funding: [t("待放款", "Awaiting funds"), "iris"],
  verify: [t("待入金核验", "Verifying"), "blue"],
  cancel: [t("取消待审", "Cancelling"), "gold"],
  closed: [t("已完成", "Complete"), "mint"],
  settled: [t("已结清", "Repaid"), "mint"],
  rejected: [t("已驳回", "Declined"), "rose"],
  blocked: [t("核验异常", "Mismatch"), "rose"],
  withdrawn: [t("已撤销", "Withdrawn"), "plain"],
  cancelled: [t("已取消", "Cancelled"), "plain"],
  secure: [t("待补足担保", "Coverage due"), "gold"],
  pledge: [t("待交付抵押物", "Pledge due"), "gold"],
  securing: [t("担保确认中", "Securing"), "blue"],
  invite: [t("待确认", "Invited"), "gold"],
  accepted: [t("已接受", "Accepted"), "mint"],
  declined: [t("已拒绝", "Declined"), "plain"],
  active: [t("还款中", "Repaying"), "blue"],
} as const;
export type State = keyof typeof phase;
export type Entry = { at: number; by: string; title: string; note?: string };
export type Ticket = Draft & {
  key: string;
  id: number;
  state: State;
  reference?: string;
  subject?: string;
  logs: Entry[];
  reason?: string;
  started?: boolean;
  batch?: string;
  author?: string;
};
export function identity(k: Kind, id: number) {
  return (
    (["loan", "contribution", "exchange"].includes(k) ? k : "welfare") +
    "-" +
    id
  );
}
export function caption(r: Ticket): Style {
  if (r.author)
    return { label: t("担保邀请", "Guarantee"), icon: UserCheck, tone: "blue" };
  return r.kind === "loan"
    ? { ...kinds.loan, label: t("借款申请", "Loan") }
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
export const applicant = t("我", "Me");
export const system = t("系统", "System");
export function mine(r: Ticket) {
  return !r.author;
}
export const loanKinds: Kind[] = ["loan", "contribution"];
export function available(rows: Ticket[], partial: boolean) {
  return partial ? rows.filter((r) => !loanKinds.includes(r.kind)) : rows;
}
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
      return t("补材料", "Respond");
    case "claim":
      return t("查看合同", "Contract");
    case "secure":
      return t("补足担保", "Secure");
    case "pledge":
      return t("关联合同", "Link contract");
    case "invite":
      return t("回应邀请", "Respond");
    default:
      return t("查看", "View");
  }
}
export function newTicket(draft: Draft, id: number, at = Date.now()): Ticket {
  const state =
    draft.kind === "exchange"
      ? "payout"
      : draft.kind === "contribution"
        ? "verify"
        : draft.kind === "loan" && draft.gap
          ? "secure"
          : "review";
  const title =
    draft.kind === "exchange"
      ? t("已兑换，等待发放", "Redeemed, awaiting delivery")
      : draft.kind === "contribution"
        ? t("登记出借", "Deposit registered")
        : t("提交申请", "Submitted");
  const reference =
    draft.kind === "contribution"
      ? "DEP-" + id
      : draft.kind === "exchange"
        ? "EX-" + new Date(at).toISOString().slice(0, 10).replaceAll("-", "") + "-" + String(id).padStart(6, "0")
        : undefined;
  return {
    ...draft,
    id,
    key: identity(draft.kind, id),
    state,
    reference,
    logs: [{ at, by: applicant, title, note: draft.note }],
  };
}
const M = 1_000_000;
export function examples(): Ticket[] {
  const now = Date.UTC(2026, 11, 25, 9, 10);
  const batch = "BATCH-20261225-000012";
  const lossFacts: [string, string][] = [
    [t("星系", "System"), "F-NMX6"],
    [t("击毁报告", "Killmail"), "#139267042"],
    [t("战损时间", "Time of loss"), "12-24 21:06"],
  ];
  const seed = (
    kind: Kind,
    id: number,
    p: number,
    state: State,
    item: string,
    m: number,
    mins: number,
    extra: Partial<Ticket> = {},
  ): Ticket => {
    const initial = newTicket(
      { kind, pilot: pilots[p], item, amount: m * M, note: extra.note || "" },
      id,
      now - mins * 60000,
    );
    const logs = initial.logs;
    const event = (by: string, title: string, lag: number, note?: string) =>
      logs.unshift({ at: now - (mins - lag) * 60000, by, title, note });
    if (extra.author)
      logs[0] = {
        at: logs[0].at,
        by: extra.author,
        title: t("发来担保邀请", "Sent invitation"),
      };
    if (state === "info")
      event("青岚", t("要求补充", "Information requested"), 55, extra.reason);
    if (
      [
        "payout",
        "claim",
        "closed",
        "blocked",
        "funding",
        "active",
        "settled",
        "cancel",
      ].includes(state) &&
      !["exchange", "contribution"].includes(kind)
    )
      event("北辰", t("批准申请", "Approved"), 65);
    if (state === "claim")
      event(system, t("交付合同已同步", "Contract matched"), 86, extra.batch);
    if (state === "cancel")
      event(
        applicant,
        t("申请取消", "Requested cancellation"),
        115,
        extra.reason,
      );
    if (state === "rejected")
      event("青岚", t("驳回申请", "Declined"), 145, extra.reason);
    if (state === "blocked")
      event(system, t("合同核验异常", "Contract mismatch"), 149, extra.reason);
    if (state === "active" || state === "settled")
      event(system, t("放款核验完成", "Disbursement verified"), 185);
    if (state === "closed" || state === "settled")
      event(system, phase[state][0], 238);
    return { ...initial, ...extra, state };
  };
  return [
    seed("solo", 152, 0, "info", t("狂怒者级", "Vexor"), 185, 100, {
      note: t(
        "F-NMX6 星门遭遇战，撤离时损失。",
        "Lost on the F-NMX6 gate during withdrawal.",
      ),
      reason: t(
        "请补充本次作战的战报链接或舰队指挥名称。",
        "Add the battle report link or fleet commander name.",
      ),
      killmail: "139267042",
      facts: lossFacts,
    }),
    seed(
      "loan",
      36,
      0,
      "invite",
      t("北辰的借款担保", "Guarantee for 北辰"),
      120,
      118,
      {
        author: "北辰",
        facts: [
          [t("借款本金", "Principal"), money(1000 * M)],
          [t("借款期限", "Term"), t("30 天", "30 days")],
        ],
      },
    ),
    seed(
      "growth",
      151,
      1,
      "claim",
      t("启航配装 × 1", "Starter fit × 1"),
      0,
      142,
      {
        batch,
        reference: "WF-20261225-000037",
        hull: 621,
        facts: [[t("舰型", "Hull"), t("狞獾级", "Caracal")]],
      },
    ),
    seed("srp", 150, 0, "review", t("缪宁级", "Muninn"), 228.5, 177, {
      killmail: "139266823",
      note: t("参加军团防御舰队。", "Corporation defense fleet."),
      facts: [
        [t("军团活动", "Fleet"), t("北部防御集结", "Northern defense")],
        [t("星系", "System"), "4-HWWF"],
        [t("击毁报告", "Killmail"), "#139266823"],
      ],
    }),
    seed(
      "exchange",
      152,
      2,
      "payout",
      t(
        "共和国舰队中型护盾扩展装置 × 2",
        "Republic Fleet Medium Shield Extender × 2",
      ),
      0,
      216,
      { redemption: { id: "shield-extender-v1", count: 2, charge: 600 } },
    ),
    seed("loan", 34, 0, "secure", t("30 天到期还本", "30 days"), 1000, 264, {
      gap: 200 * M,
      facts: [
        [t("还款方式", "Repayment"), t("到期一次还清", "Lump sum")],
        [t("可用额度", "Credit available"), money(800 * M, true)],
      ],
    }),
    seed(
      "activity",
      149,
      2,
      "payout",
      t("冬季集结礼包 × 1", "Winter fleet pack × 1"),
      0,
      301,
      {
        facts: [
          [t("提交凭证", "Evidence"), t("参战截图 × 2", "Two screenshots")],
        ],
      },
    ),
    seed("supercarrier", 125, 1, "payout", t("赫尔级", "Hel"), 1500, 382, {
      contract: "#235974270",
      facts: [
        [t("购舰合同", "Purchase contract"), "#235974270"],
        [t("舰型", "Hull"), t("赫尔级", "Hel")],
      ],
    }),
    seed(
      "exchange",
      145,
      2,
      "claim",
      t("纳米体修复粘合剂 × 500", "Nanite Repair Paste × 500"),
      0,
      469,
      { batch, reference: "EX-20261225-000008", started: true },
    ),
    seed(
      "contribution",
      47,
      0,
      "verify",
      t("个人出借", "Personal deposit"),
      2000,
      531,
      { reference: "DEP-47" },
    ),
    seed(
      "activity",
      142,
      1,
      "cancel",
      t("后勤配装 × 1", "Logistics fit × 1"),
      0,
      712,
      { reason: t("申请时选错了接收角色。", "Wrong receiving character.") },
    ),
    seed("titan", 119, 0, "blocked", t("神使级", "Avatar"), 3500, 1504, {
      reason: t(
        "合同金额与核准金额不一致，等待发放人员复核。",
        "Amount mismatch. The issuer must check the contract.",
      ),
      reference: "WF-20261224-000016",
    }),
    seed("loan", 26, 0, "active", t("分期还款", "Installments"), 500, 2230, {
      facts: [
        [t("下期应还", "Next payment"), money(260 * M)],
        [t("还款日期", "Due"), "2027-01-24"],
      ],
    }),
    seed(
      "exchange",
      122,
      0,
      "payout",
      t("损伤控制 II × 3", "Damage Control II × 3"),
      0,
      2930,
      { started: true },
    ),
    seed("solo", 117, 0, "rejected", t("伊什塔级", "Ishtar"), 260, 3410, {
      reason: t("该损失已按军团补损办理。", "Already covered by fleet SRP."),
    }),
    seed(
      "growth",
      106,
      2,
      "closed",
      t("技能训练奖励", "Training reward"),
      0,
      4567,
      { facts: [[t("已入账", "Credited"), t("300 果壳币", "300 coins")]] },
    ),
    seed("loan", 22, 0, "settled", t("到期一次还清", "Lump sum"), 300, 8421),
    seed("srp", 96, 0, "closed", t("奥内罗斯级", "Oneiros"), 224, 9341),
  ];
}

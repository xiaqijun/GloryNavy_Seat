import { getLocale } from "@/lib/i18n";
import { money, type Row, type Owner } from "@/modules/wallet/api";
import {
  journalRowLabel,
  journalRows,
  type JournalRow,
} from "@/modules/wallet/journal-rows";
import { localDay, dayAfter, type Interval } from "./period";

export type AccountLedger = {
  owner: Owner;
  rows: Row[];
  names?: Record<string, string>;
  closing?: string | null;
};
export type Entry = {
  row: JournalRow;
  owner: Owner;
  names?: Record<string, string>;
};
export type Flow = "income" | "expense" | "tax" | "market" | "fees";
const market = new Set([
  "market_transaction",
  "market_provider_tax",
  "transaction_tax",
  "brokers_fee",
]);
const transfers = new Set([
  "player_donation",
  "corporation_account_withdrawal",
  "corporation_payment",
  "corporation_bulk_payment",
]);
export function matches({ row }: Entry, flow: Flow) {
  const ref = row.ref_type ?? "";
  if (flow === "tax") return row.display_kind === "tax";
  if (flow === "market") return row.display_kind !== "tax" && market.has(ref);
  if (flow === "fees")
    return (
      row.display_kind !== "tax" &&
      market.has(ref) &&
      ref !== "market_transaction"
    );
  return flow === "income" ? Number(row.amount) > 0 : Number(row.amount) < 0;
}
export function whole(value: string | null | undefined) {
  const raw = money(value);
  return raw === "—" ? raw : raw.split(".")[0].replace(/^-0$/, "0");
}
export function summaryISK(value: string | null, compact: boolean) {
  if (!compact || value == null) return whole(value);
  const n = Number(value);
  const units = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
  ] as const;
  const unit = units.find(([size]) => Math.abs(n) >= size);
  return unit ? Number((n / unit[0]).toFixed(2)) + unit[1] : whole(value);
}
export const mask = "••••••";
export const stamp = (d?: string) =>
  d
    ? new Date(d).toLocaleString(getLocale(), {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
    : "—";
export function summarize(ledgers: AccountLedger[], range: Interval) {
  // Use one shared decimal scale for all currencies in the report, including sub-cent ESI data.
  let scale = 2;
  const parse = (v: string) => {
    const p = money(v).replaceAll(",", "");
    if (p === "—") throw new Error("Invalid wallet amount");
    return p;
  };
  for (const ledger of ledgers) {
    if (ledger.closing != null)
      scale = Math.max(scale, parse(ledger.closing).split(".")[1].length);
    for (const row of ledger.rows)
      for (const v of [row.amount, row.tax])
        if (v != null) scale = Math.max(scale, parse(v).split(".")[1].length);
  }
  const decimal = (v?: string | null) => {
    const [i, f] = parse(v ?? "0").split(".");
    return BigInt(i + f.padEnd(scale, "0"));
  };
  const display = (v: bigint) => {
    const digits = (v < 0n ? -v : v).toString().padStart(scale + 1, "0");
    return (
      (v < 0n ? "-" : "") + digits.slice(0, -scale) + "." + digits.slice(-scale)
    );
  };
  let total = 0n,
    known = ledgers.length > 0,
    tax = 0n,
    trading = 0n,
    fees = 0n,
    income = 0n,
    expense = 0n,
    earned = 0n,
    spent = 0n;
  const entries: Entry[] = [];
  const groups = {
    income: new Map<string, bigint>(),
    expense: new Map<string, bigint>(),
  };
  const parts = (values: Map<string, bigint>) =>
    [...values]
      .sort(([, a], [, b]) => (a === b ? 0 : a > b ? -1 : 1))
      .map(([label, amount]) => ({ label, amount: display(amount) }));
  const days = new Map<string, { income: bigint; expense: bigint }>();
  for (const { owner, rows, closing, names } of ledgers) {
    if (closing == null) known = false;
    else total += decimal(closing);
    const seen = new Set<string>();
    for (const raw of rows) {
      if (!raw.date || !Number.isFinite(Date.parse(raw.date)))
        throw new Error("Invalid journal date");
      const date = localDay(new Date(raw.date));
      const key = raw.id + ":" + (raw.entry_key ?? "");
      if (date < range.from || date > range.until || seen.has(key)) continue;
      seen.add(key);
      const day = days.get(date) ?? { income: 0n, expense: 0n };
      const amount = decimal(raw.amount);
      if (!transfers.has(raw.ref_type ?? "")) {
        if (amount > 0n) earned += amount;
        else spent -= amount;
      }
      for (const row of journalRows(
        [raw],
        owner.kind === "character" ? owner.id : undefined,
      )) {
        const entry = { row, owner, names };
        entries.push(entry);
        const v = decimal(row.amount);
        if (v !== 0n) {
          const group = v > 0n ? groups.income : groups.expense;
          const label = journalRowLabel(row);
          group.set(label, (group.get(label) ?? 0n) + (v > 0n ? v : -v));
        }
        if (v > 0n) {
          income += v;
          day.income += v;
        } else {
          expense -= v;
          day.expense -= v;
        }
        if (matches(entry, "tax")) tax -= v;
        if (matches(entry, "market")) trading += v;
        if (matches(entry, "fees")) fees -= v;
      }
      days.set(date, day);
    }
  }
  entries.sort((a, b) => Date.parse(b.row.date!) - Date.parse(a.row.date!));
  // Work backwards from each period's actual closing balance. Never assume an unknown balance is zero.
  let balance = total;
  const points = [];
  for (let day = range.until; day >= range.from; day = dayAfter(day, -1)) {
    const row = days.get(day) ?? { income: 0n, expense: 0n };
    // The graph uses numbers for coordinates. Daily comparisons must never
    // round-trip the ledger's decimal strings through floating point.
    const exact = {
      income: display(row.income),
      expense: display(row.expense),
      net: display(row.income - row.expense),
      balance: known ? display(balance) : null,
    };
    points.push({
      day,
      exact,
      income: Number(exact.income),
      expense: Number(exact.expense),
      net: Number(exact.net),
      balance: exact.balance == null ? null : Number(exact.balance),
    });
    balance -= row.income - row.expense;
  }
  return {
    balance: known ? display(total) : null,
    income: display(income),
    expense: display(expense),
    net: display(income - expense),
    tax: display(tax),
    market: display(trading),
    fees: display(fees),
    earned: display(earned),
    spent: display(spent),
    entries,
    composition: {
      income: parts(groups.income),
      expense: parts(groups.expense),
    },
    points: points.reverse(),
  };
}
export type Report = ReturnType<typeof summarize>;

export function groupRecords(items: Entry[], capacity: number) {
  const result: Entry[][] = [];
  let page: Entry[] = [];
  for (let i = 0; i < items.length; i++) {
    const entry = items[i],
      next = items[i + 1];
    const pair =
      entry.row.display_kind === "gross" &&
      next?.row.display_kind === "tax" &&
      next.row.id === entry.row.id &&
      next.owner.id === entry.owner.id;
    if (page.length && page.length + (pair ? 2 : 1) > capacity) {
      result.push(page);
      page = [];
    }
    page.push(entry);
    if (pair) {
      page.push(next);
      i++;
    }
  }
  if (page.length) result.push(page);
  return result;
}

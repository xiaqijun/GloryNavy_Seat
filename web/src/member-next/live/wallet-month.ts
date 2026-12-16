import { sumWalletBalances } from "@/modules/system/wallet-total";
import type { Summary } from "@/modules/wallet/api";

type Entry = Summary["items"][number];
const day = 86_400_000;

// The source is a decimal string from sumWalletBalances. Truncate only after division.
function perDay(total: string | null, elapsed: number) {
  if (total == null) return null;
  const [whole, fraction] = total.split(".");
  return (
    (BigInt(whole + fraction) * BigInt(day)) /
    (BigInt(elapsed) * 10n ** BigInt(fraction.length))
  ).toString();
}

export function monthlyWallet(rows: (Entry | undefined)[], now: Date) {
  const sum = (key: keyof Entry) => sumWalletBalances(rows.map((row) => row?.[key]));
  const income = sum("earned_income");
  const expense = sum("spent_expense");
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const elapsed = Math.max(day, now.getTime() - start.getTime());
  return {
    income,
    expense,
    balance: sum("balance"),
    net: expense == null ? null : sumWalletBalances([income, expense.startsWith("-") ? expense.slice(1) : "-" + expense]),
    tax: sum("corporation_tax_paid"),
    market: sum("market_transaction_net"),
    earnedPerDay: perDay(income, elapsed),
    spentPerDay: perDay(expense, elapsed),
  };
}

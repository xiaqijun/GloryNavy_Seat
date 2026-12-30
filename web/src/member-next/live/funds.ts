import { useQuery } from "@tanstack/react-query";
import * as api from "@/modules/wallet/api";
import { summarize, type AccountLedger } from "./ledger";
import { apiRange, localDay, type Interval } from "./period";
export function useWalletContext(user: string, member = "") {
  return useQuery({
    queryKey: ["wallet", "context", user, member],
    queryFn: ({ signal }) => api.context(member, signal),
    refetchInterval: 60000,
    refetchOnWindowFocus: true,
  });
}
export const personal = (owners: api.Owner[]) =>
  owners.filter(
    (o) => o.kind === "character" && o.journal && o.divisions.includes(0),
  );
export async function readPeriod(
  owners: api.Owner[],
  range: Interval,
  signal: AbortSignal,
) {
  const bounds = apiRange(range);
  const history = range.until !== localDay(new Date());
  const ledgers: AccountLedger[] = [];
  // Limit fan-out for accounts with many characters. A failed page invalidates the whole result.
  for (let start = 0; start < owners.length; start += 3) {
    signal.throwIfAborted();
    const batch = await Promise.all(
      owners.slice(start, start + 3).map(async (owner) => {
        const entries = await api.journal(owner, 0, bounds, signal);
        const latest = history
          ? (entries.items[0] ??
            (
              await api.records(
                owner,
                0,
                "journal",
                { until: bounds.until },
                signal,
              )
            ).items[0])
          : (await api.records(owner, 0, "balance", {}, signal)).items[0];
        return {
          owner,
          rows: entries.items,
          names: entries.names,
          closing: latest?.balance,
        };
      }),
    );
    ledgers.push(...batch);
  }
  return summarize(ledgers, range);
}
export function useLedger(
  user: string,
  member: string,
  owners: api.Owner[],
  range: Interval,
) {
  return useQuery({
    queryKey: [
      "wallet",
      "ledger",
      user,
      member,
      owners.map((o) => [o.id, o.name]),
      range,
    ],
    queryFn: ({ signal }) => readPeriod(owners, range, signal),
    enabled: owners.length > 0,
    staleTime: 60000,
    refetchInterval: () => range.until === localDay(new Date()) ? 60000 : false,
    retry: false,
  });
}

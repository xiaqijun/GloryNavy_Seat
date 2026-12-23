import { useQuery } from "@tanstack/react-query";
import { getModuleCatalog } from "@/app/catalog";
import { getData } from "@/lib/http";

type Entry = { user_id: string; name: string; online: boolean | null; pap: number | null };
type Stats = { items: Entry[] };

export function isDirectoryStats(value: unknown): value is Stats {
  if (!value || typeof value !== "object" || !("items" in value) ||
      !Array.isArray(value.items) || value.items.length > 25) return false;
  const seen = new Set<string>();
  return value.items.every((v) => {
    if (!v || typeof v !== "object" || typeof v.user_id !== "string" ||
        !v.user_id || seen.has(v.user_id) || typeof v.name !== "string" ||
        !(v.online === null || typeof v.online === "boolean") ||
        !(v.pap === null || (Number.isSafeInteger(v.pap) && v.pap >= 0))) return false;
    seen.add(v.user_id);
    return true;
  });
}

export function indexDirectoryStats(ids: readonly string[], data?: Stats) {
  const names = new Map<string, string>();
  const online = new Map<string, boolean>();
  const pap = new Map<string, number>();
  for (const row of data?.items ?? []) {
    if (!ids.includes(row.user_id)) continue;
    if (row.name) names.set(row.user_id, row.name);
    if (row.online !== null) online.set(row.user_id, row.online);
    if (row.pap !== null) pap.set(row.user_id, row.pap);
  }
  return { names, online: data ? online : null, pap: data ? pap : null };
}

export function useDirectoryStats(actor: string, rows: readonly { user_id: string }[]) {
  const catalog = useQuery({
    queryKey: ["host", "modules"],
    queryFn: ({ signal }) => getModuleCatalog(signal),
  });
  const ids = rows.map((m) => m.user_id);
  const enabled = ids.length > 0 && catalog.isSuccess && catalog.data.some(m => m.id === "attendance");
  const query = useQuery({
    queryKey: ["attendance", "directory-stats", actor, ids],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      for (const id of ids) params.append("user_id", id);
      return getData("/api/v1/attendance/directory-stats?" + params, isDirectoryStats, signal);
    },
    enabled,
    refetchInterval: 30000,
    retry: false,
  });
  return {
    ...indexDirectoryStats(ids, enabled && query.isSuccess ? query.data : undefined),
    fetching: enabled && query.isFetching,
    refresh: () => { if (enabled) void query.refetch(); },
  };
}

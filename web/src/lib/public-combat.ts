// The anonymous activity endpoint also returns online statistics. Only this
// projection, never the endpoint payload, may enter a public HTML document.
export type CombatSnapshot = {
  corporation_id: 98530802;
  updated_at: string;
  months: { month: string; kills: number; value: number | null }[];
};

export function publicCombatSnapshot(input: unknown): CombatSnapshot | null {
  if (!input || typeof input !== "object") return null;
  const data = input as CombatSnapshot;
  if (data.corporation_id !== 98530802 || !Array.isArray(data.months) ||
      data.months.length !== 6 || typeof data.updated_at !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(data.updated_at)) return null;
  const updated = new Date(data.updated_at);
  if (!Number.isFinite(updated.getTime())) return null;
  const months: CombatSnapshot["months"] = [];
  for (const [index, row] of data.months.entries()) {
    const month = new Date(Date.UTC(updated.getUTCFullYear(), updated.getUTCMonth() - 5 + index, 1))
      .toISOString().slice(0, 7);
    if (row?.month !== month || !Number.isSafeInteger(row.kills) || row.kills < 0 ||
        (row.value !== null && (!Number.isFinite(row.value) || row.value < 0))) return null;
    months.push({ month, kills: row.kills, value: row.value });
  }
  return { corporation_id: 98530802, updated_at: updated.toISOString(), months };
}

export function freshCombatSnapshot(input: unknown, now: number): CombatSnapshot | null {
  const data = input as { corporation_id?: unknown; combat?: {
    months?: unknown; updated_at?: unknown; stale?: unknown;
  } } | null;
  if (data?.combat?.stale !== false) return null;
  const snapshot = publicCombatSnapshot({
    corporation_id: data.corporation_id,
    updated_at: data.combat.updated_at,
    months: data.combat.months,
  });
  if (!snapshot) return null;
  const age = now - Date.parse(snapshot.updated_at);
  return age >= -60_000 && age <= 30 * 60_000 ? snapshot : null;
}

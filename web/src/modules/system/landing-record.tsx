import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { getLocale, msg } from "@/lib/i18n";
import { getPublicActivity, type CombatMonth } from "./public-activity-api";
import { publicCombatSnapshot } from "@/lib/public-combat";
import savedCombat from "@/lib/public-combat.json";

function builtCombat() {
  const raw = typeof document === "undefined"
    ? import.meta.env.SEAT_PRERENDER_COMBAT
    : document.getElementById("root")?.dataset.publicCombat;
  if (raw) {
    try {
      const snapshot = publicCombatSnapshot(JSON.parse(raw));
      if (snapshot) return snapshot;
    } catch {
      // A partial document must not prevent a fresh anonymous request.
    }
  }
  return publicCombatSnapshot(savedCombat);
}

const defaultCombat = builtCombat();

// Both the current reading and the milestone use one refresh clock and snapshot.
export function useLandingActivity() {
  const [openedAt] = useState(Date.now);
  const activity = useQuery({
    queryKey: ["public", "corporation-activity"],
    queryFn: ({ signal }) => getPublicActivity(signal),
    staleTime: 15_000,
    refetchInterval: 30_000,
    retry: 1,
  });
  const now = new Date(Math.max(openedAt, activity.dataUpdatedAt));
  // Keep the dated defaults separate from the query cache. A new visit must
  // immediately request live data; unknown counts in a live month stay unknown.
  const live = activity.data?.combat;
  const fallback = !live || (live.stale && defaultCombat &&
    Date.parse(live.updated_at) < Date.parse(defaultCombat.updated_at));
  const combat = fallback && defaultCombat ? { ...defaultCombat, stale: false } : live;
  const dated = !!combat && (fallback || combat.stale || activity.isError ||
    combat.months.at(-1)?.month !== now.toISOString().slice(0, 7));
  return { activity, now, combat, dated };
}

export type LandingActivity = ReturnType<typeof useLandingActivity>;

export function compactISK(value: number) {
  return value.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
}

function peakMonth(months: CombatMonth[], now: Date) {
  // A gap or an unknown count makes a comparison unreliable. In a tie,
  // show the most recent month. Zero is a valid count but not a highlight.
  let best: CombatMonth | undefined;
  for (let i = 0; i < 6; i++) {
    const expected = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + i, 1));
    const row = months[i];
    if (!row || row.month !== expected.toISOString().slice(0, 7) || row.kills === null) return;
    if (row.kills > 0 && row.kills >= (best?.kills ?? 0)) best = row;
  }
  return best;
}

export function LandingRecord({ activity, now, combat, dated }: LandingActivity) {
  if (!combat || combat.stale || activity.isError) return null;
  const peak = peakMonth(combat.months, dated ? new Date(combat.updated_at) : now);
  if (peak?.kills == null) return null;
  const month = new Date(peak.month + "-01T00:00:00Z");
  const label = getLocale() === "zh-CN"
    ? peak.month.replace("-", ".")
    : month.toLocaleDateString(getLocale(), { year: "numeric", month: "short", timeZone: "UTC" });
  return (
    <div className="landing-record">
      <dt><time dateTime={peak.month}>{label}</time></dt>
      <dd>
        <strong>{dated ? msg("单月最高参与击毁") : msg("近六个月单月击毁纪录")}</strong>
        <a href="https://zkillboard.com/corporation/98530802/" target="_blank" rel="noopener noreferrer">
          {msg("参与 {0} 次击毁", peak.kills.toLocaleString(getLocale()))}
          {peak.value != null && <span>{msg("估值 {0} ISK", compactISK(peak.value))}</span>}
          <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </dd>
    </div>
  );
}

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { getLocale, msg } from "@/lib/i18n";
import { getPublicActivity, type CombatMonth } from "./public-activity-api";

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
  return { activity, now };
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

export function LandingRecord({ activity, now }: LandingActivity) {
  const combat = activity.data?.combat;
  if (!combat || combat.stale || activity.isError) return null;
  const peak = peakMonth(combat.months, now);
  if (peak?.kills == null) return null;
  const month = new Date(peak.month + "-01T00:00:00Z");
  const label = getLocale() === "zh-CN"
    ? peak.month.replace("-", ".")
    : month.toLocaleDateString(getLocale(), { year: "numeric", month: "short", timeZone: "UTC" });
  return (
    <div className="landing-record">
      <dt><time dateTime={peak.month}>{label}</time></dt>
      <dd>
        <strong>{msg("近六个月单月击毁纪录")}</strong>
        <a href="https://zkillboard.com/corporation/98530802/" target="_blank" rel="noopener noreferrer">
          {msg("参与 {0} 次击毁", peak.kills.toLocaleString(getLocale()))}
          {peak.value != null && <span>{msg("估值 {0} ISK", compactISK(peak.value))}</span>}
          <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </dd>
    </div>
  );
}

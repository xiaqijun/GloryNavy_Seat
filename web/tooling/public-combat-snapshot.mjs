import { readFile } from "node:fs/promises";
import { freshCombatSnapshot, publicCombatSnapshot } from "../src/lib/public-combat.ts";

// Only a release build requests the public projection. Both languages and
// both HTML documents share this one input. React rendering stays offline.
export async function releaseCombatSnapshot(refresh) {
  const saved = publicCombatSnapshot(JSON.parse(await readFile(
    new URL("../src/lib/public-combat.json", import.meta.url), "utf8",
  )));
  if (!saved) throw new Error("Invalid public combat snapshot on disk");
  if (refresh) {
    try {
      const response = await fetch("https://seat.glorynavy.com/api/v1/eve/public/activity", {
        signal: AbortSignal.timeout(12000),
        credentials: "omit",
        redirect: "error",
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const snapshot = freshCombatSnapshot((await response.json()).data, Date.now());
      if (snapshot && snapshot.updated_at >= saved.updated_at) return snapshot;
    } catch {
      // Never log response bodies, which can contain unrelated metrics.
    }
    console.warn("Combat refresh unavailable. Using the dated snapshot from", saved.updated_at);
  }
  return saved;
}

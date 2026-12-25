import { useQuery } from "@tanstack/react-query";
import { apiFetch, APIError } from "@/lib/http";
import { msg } from "@/lib/i18n";
import * as api from "@/modules/welfare/api";

export type Benefit =
  "srp" | "solo" | "growth" | "activity" | "supercarrier" | "titan";

export type WelfareDraft = {
  kind: Benefit;
  user: string;
  key: string;
  corp: string;
  pilot: string;
  project: string;
  km: string;
  event?: string;
  proof?: string;
  note: string;
  contract: string;
  contractOwner?: string;
  crew?: string[];
  images: File[];
};

export function startDraft(
  user: string,
  kind: Benefit,
  initial: URLSearchParams,
  value?: unknown,
): WelfareDraft {
  if (
    value &&
    typeof value === "object" &&
    "user" in value &&
    value.user === user &&
    "kind" in value &&
    value.kind === kind
  )
    return value as WelfareDraft;
  const project = initial.get("project") || "";
  const loss = kind === "srp" || kind === "solo";
  return {
    kind,
    user,
    key: crypto.randomUUID(),
    corp: initial.get("corp") || "",
    pilot: initial.get("pilot") || "",
    project:
      kind === "activity" && /^[1-9]\d*$/.test(project)
        ? "activity_" + project
        : project,
    km: loss ? initial.get("km") || "" : "",
    contract: kind === "growth" ? "" : initial.get("contract") || "",
    note: "",
    images: [],
  };
}

export function matchesApplication(
  row: unknown,
  draft: WelfareDraft,
): row is api.Case {
  if (
    !api.isCase(row) ||
    !/^[1-9]\d*$/.test(row.id) ||
    row.account_id !== draft.user ||
    row.corporation_id !== draft.corp ||
    row.kind !== draft.project ||
    row.detail.character_id !== draft.pilot
  )
    return false;
  if (draft.kind === "srp" || draft.kind === "solo")
    return row.detail.killmail_id === draft.km;
  if (draft.kind === "supercarrier" || draft.kind === "titan")
    return row.detail.contract_id === draft.contract;
  return draft.kind === "growth";
}

export function sameActivity(row: api.Case, draft: WelfareDraft) {
  return (
    row.account_id === draft.user &&
    row.corporation_id === draft.corp &&
    row.kind === draft.project &&
    "activity_batch_key" in row.detail &&
    row.detail.activity_batch_key === draft.key
  );
}

export async function loadPersonalCases(
  user: string,
  corp: string,
  kind: string,
  signal?: AbortSignal,
) {
  const records: api.Case[] = [];
  let cursor = "";
  do {
    const page = await api.list(corp, false, kind, cursor, signal);
    records.push(
      ...page.items.filter(
        (row) => row.account_id === user && row.corporation_id === corp,
      ),
    );
    const next = page.next_cursor;
    if (
      next &&
      (!/^[1-9]\d*$/.test(next) || (cursor && BigInt(next) >= BigInt(cursor)))
    )
      throw new Error(msg("分页信息异常"));
    cursor = next;
  } while (cursor);
  return records;
}

export function occupiedGrowth(records: api.Case[], policy: api.Policy) {
  const ship = policy.config.ship_type_id;
  return records.find(
    (row) =>
      row.kind.startsWith("growth_") &&
      !["cancelled", "rejected"].includes(row.state) &&
      (row.detail.ship_type_id && row.detail.ship_type_id !== "0"
        ? row.detail.ship_type_id === ship
        : row.kind === policy.kind),
  );
}

export function claimedActivity(
  records: api.Case[],
  policy: api.Policy,
  pilot: string,
) {
  const limit = policy.config.claim_limit;
  if (!limit) return;
  const matches = records.filter(
    (r) =>
      r.kind === policy.kind &&
      r.detail.character_id === pilot &&
      !["cancelled", "rejected"].includes(r.state),
  );
  // The service counts distinct batches per recipient. Older cases with no
  // batch key each consume one slot, identified by the case ID.
  const batches = new Set(
    matches.map(({ detail, id }) =>
      "activity_batch_key" in detail && detail.activity_batch_key
        ? detail.activity_batch_key
        : id,
    ),
  );
  return batches.size >= limit ? matches[0] : undefined;
}

export const pendingKey = (user: string) =>
  ["request-activity-retry", user] as const;

// Keep screenshots in this login's QueryClient only. Never serialize a draft or a CSRF token.
export function usePendingActivity(user: string) {
  return useQuery<WelfareDraft | null>({
    queryKey: pendingKey(user),
    enabled: false,
    initialData: null,
    queryFn: () => null,
    gcTime: Infinity,
    staleTime: Infinity,
  }).data;
}

export function usePendingActivityCount(user: string) {
  return usePendingActivity(user)?.crew?.length ?? 0;
}

export function validImage(file: File) {
  return (
    file.size > 0 &&
    file.size <= 2 * 1024 * 1024 &&
    ["image/jpeg", "image/png", "image/webp"].includes(file.type)
  );
}

// The multipart handler checks the content, independently of the filename
// and browser-supplied MIME type. Only read the signature, not the image.
export async function hasImageSignature(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 14).arrayBuffer());
  const signature = String.fromCharCode(...bytes);
  return (
    signature.startsWith("\x89PNG\r\n\x1a\n") ||
    signature.startsWith("\xff\xd8\xff") ||
    (signature.startsWith("RIFF") && signature.slice(8) === "WEBPVP")
  );
}

export function remainingCrew(draft: WelfareDraft, records: api.Case[]) {
  const recorded = new Set(
    records
      .filter((r) => sameActivity(r, draft))
      .map((r) => r.detail.character_id),
  );
  return (draft.crew ?? []).filter((id) => !recorded.has(id));
}

export async function submitActivity(
  draft: WelfareDraft,
  csrf: string,
  crew: string[],
) {
  const form = new FormData();
  form.set("request_key", draft.key);
  form.set("corporation_id", draft.corp);
  form.set("project_id", draft.project.slice(9));
  for (const id of crew) form.append("character_id", id);
  for (const image of draft.images) form.append("images", image);
  if (draft.note.trim()) form.set("description", draft.note.trim());
  if (draft.contract) form.set("contract_id", draft.contract);
  const response = await apiFetch("/api/v1/welfare/activity/applications", {
    credentials: "same-origin",
    method: "POST",
    headers: { "X-CSRF-Token": csrf },
    body: form,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok)
    throw new APIError(
      payload?.error?.message || msg("提交失败"),
      response.status,
      payload?.request_id,
    );
  const rows: unknown[] = Array.isArray(payload?.data?.cases)
    ? payload.data.cases
    : [payload?.data];
  if (
    rows.length !== crew.length ||
    !rows.every(api.isCase) ||
    !rows.every((r) => sameActivity(r, draft)) ||
    crew.some((id) => !rows.some((r) => r.detail.character_id === id))
  )
    throw new Error(msg("返回格式异常，请刷新核对"));
  return rows[0].id;
}

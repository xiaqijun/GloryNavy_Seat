import type { SettlementBatch, SettlementView } from "./settlement-api";

export type DuplicateCandidate = {
  contract_id: string;
  recipient_id: string;
  issuer_id: string;
  issued_at: string;
  status: string;
  title: string;
  reward: string;
  match: "total" | "partial" | "items" | "reference";
};

export type DuplicateCheck = {
  state: "clear" | "suspected" | "incomplete" | "source_conflict";
  candidates: DuplicateCandidate[];
  truncated: boolean;
};

function validCandidate(value: unknown): value is DuplicateCandidate {
  if (!value || typeof value !== "object") return false;
  const c = value as Partial<DuplicateCandidate>;
  return [c.contract_id, c.recipient_id, c.issuer_id].every(
    id => typeof id === "string" && /^[1-9]\d*$/.test(id),
  ) && typeof c.issued_at === "string" && Number.isFinite(Date.parse(c.issued_at))
    && typeof c.status === "string" && !!c.status && typeof c.title === "string"
    && typeof c.reward === "string" && /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(c.reward)
    && ["total", "partial", "items", "reference"].includes(c.match ?? "");
}

export function isDuplicateCheck(value: unknown): value is DuplicateCheck {
  if (!value || typeof value !== "object") return false;
  const check = value as Partial<DuplicateCheck>;
  return typeof check.truncated === "boolean"
    && Array.isArray(check.candidates) && check.candidates.every(validCandidate)
    && (check.state === "incomplete" || check.state === "source_conflict"
      || (check.state === "clear" && !check.truncated && !check.candidates.length)
      || (check.state === "suspected" && check.candidates.length > 0));
}

// A merged payout targets one current character. Never pair an old ID with
// an absent or ambiguous name, even when the contract scan itself is clear.
export function hasSettlementRecipient(batch: SettlementBatch) {
  const id = batch.recipient_ids[0];
  return batch.recipient_ids.length === 1 &&
    (typeof id === "number" ? Number.isSafeInteger(id) && id > 0 : typeof id === "string" && /^[1-9]\d*$/.test(id)) &&
    batch.recipient_names?.length === 1 && !!batch.recipient_names[0].trim();
}

// An individual retry may still be available while the parent is processing.
export function canRetrySettlement({ batch, items }: SettlementView) {
  if (batch.settlement_reference && !hasSettlementRecipient(batch)) return false;
  return batch.state !== "completed" && items.length === batch.total_count
    && items.every(item => item.batch_id === batch.id && item.state !== "processing" && item.attempts >= 0)
    && new Set(items.map(item => item.id)).size === items.length
    && new Set(items.map(item => `${item.source}:${item.source_id}`)).size === items.length
    && items.some(item => item.state === "failed" && item.attempts < 3);
}

export function copyPolicy({ batch, duplicate_check: check }: SettlementView) {
  const retired = ["contract_deleted", "contract_cancelled", "contract_rejected"]
    .includes(batch.delivery_status ?? "");
  if (batch.state === "completed" || batch.state === "failed" || batch.state === "partial" ||
      !batch.settlement_reference?.trim() || !hasSettlementRecipient(batch) ||
      batch.completed_count > 0 || batch.failed_count > 0 ||
      batch.delivery_status === "contract_failed" ||
      (batch.contract_id && !retired) ||
      batch.delivery_status === "awaiting_acceptance" ||
      batch.delivery_status === "multiple_contracts" ||
      batch.delivery_status === "contract_mismatch" ||
      check?.state === "source_conflict" ||
      check?.candidates.some(c => c.match === "reference")) return "blocked";
  return check?.state === "clear" ? "ready" : "confirm";
}

// Bind the acknowledgement to the evidence the operator actually saw.
// A routine poll that only changes the next job's schedule leaves it intact.
export function handoffKey({ batch, items, duplicate_check }: SettlementView) {
  return JSON.stringify([
    batch.id, batch.account_id, batch.state, batch.total_count, batch.completed_count, batch.failed_count,
    items.map(item => [item.id, item.batch_id, item.source, item.source_id, item.state]),
    batch.delivery_status, batch.contract_check, batch.contract_id, batch.contract_recipient_id,
    batch.settlement_reference, batch.recipient_ids, batch.recipient_names,
    batch.isk_minor, batch.items, duplicate_check,
  ]);
}

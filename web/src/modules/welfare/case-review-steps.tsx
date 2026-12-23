import { msg } from "@/lib/i18n";
import { states, type Case } from "./api";
import { ReviewNote } from "./case-review-notes";

type ReviewEvent = { action: string; note: string; created_at: string; snapshot?: unknown };

// A resubmission replaces the current description and evidence. Older notes must
// come from their own audit entry, never from the latest version of the case.
function auditNotes(id: string, snapshot: unknown) {
  if (!snapshot || typeof snapshot !== "object" || !("id" in snapshot) ||
    snapshot.id !== id || !("detail" in snapshot)) return;
  const d = snapshot.detail;
  if (!d || typeof d !== "object") return;
  return {
    description: "description" in d && typeof d.description === "string" ? d.description : "",
    evidence: "evidence" in d && typeof d.evidence === "string" ? d.evidence : "",
  };
}

function noteStep(label: string, at: string, value: string) {
  return { label, at, detail: value ? <ReviewNote key={value} label={label} value={value} /> : null };
}

export function caseReviewSteps(item: Case, history: ReviewEvent[]) {
  const apply = history.find(h => h.action === "apply" || h.action === "submit");
  const latest = history.map(h => h.action).lastIndexOf("resubmit");
  const original = latest < 0 ? item.detail : auditNotes(item.id, apply?.snapshot);
  const submitted = msg("提交申请");
  const supplement = msg("补充说明");
  const initialNote = apply?.note.trim() || "";
  const description = original?.description?.trim() || (initialNote !== submitted ? initialNote : "");
  const evidence = original?.evidence?.trim();
  const steps = [noteStep(submitted, item.created_at, description)];
  if (evidence && evidence !== description) steps.push(noteStep(supplement, item.created_at, evidence));

  for (const [index, event] of history.entries()) {
    const { action, note, created_at: at } = event;
    if (action === "apply" || action === "submit") {
      const text = note.trim();
      if (!text || text === submitted || text === description || text === evidence) continue;
    }
    if (action === "resubmit") {
      const detail = index === latest ? item.detail : auditNotes(item.id, event.snapshot);
      const parts = [note.trim(), detail?.description?.trim(), detail?.evidence?.trim()].filter(Boolean);
      steps.push(noteStep(supplement, at, [...new Set(parts)].join("\n")));
    } else {
      steps.push({ label: note || states[action] || msg("处理记录"), at, detail: null });
    }
  }
  return [...steps, { label: states[item.state] || msg("处理记录") }];
}

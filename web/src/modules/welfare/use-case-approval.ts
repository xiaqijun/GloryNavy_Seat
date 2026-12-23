import { useIsMutating } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useToast } from "@/components/ui/toast-context";
import { msg } from "@/lib/i18n";
import * as api from "./api";
import { useLossQuotaReview } from "./loss-quota-review";

type Options = {
  item: api.Case;
  policy?: api.Policy;
  enabled: boolean;
  csrf: string;
  done: () => void;
};

type Draft = {
  version: string;
  manual: boolean;
  price: string;
  note: string;
};

export function useCaseApproval({ item, policy, enabled, csrf, done }: Options) {
  const toast = useToast();
  const { id, version, kind, detail } = item;
  const loss = api.activeLossKinds.includes(kind);
  const capital = kind === "supercarrier" || kind === "titan";
  const reward = kind.startsWith("growth_") || kind.startsWith("activity_");
  const policyVersion = policy?.version || "0";
  const stamp = [id, version, policyVersion].join(":");
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const request = useRef<{ body: string; key: string } | null>(null);
  const appraising = useIsMutating({ mutationKey: ["welfare", "appraise", id] }) > 0;

  // A fresh valuation or policy must never inherit an override from the previous review.
  const current = draft?.version === stamp ? draft : {
    version: stamp,
    manual: false,
    price: detail.base_minor ? String(detail.base_minor / 100) : "",
    note: "",
  };
  const { manual, price, note } = current;
  const automatic = kind === "solo" && !manual;
  const editable = !automatic && !capital && !reward;
  const quote = detail.valuation;
  const appraised = quote?.state === "ready" ? quote.amount_minor : 0;
  let baseMinor = automatic ? appraised : capital ? detail.base_minor : 0;
  let priceError = "";
  if (editable && price) {
    try {
      baseMinor = api.minor(price);
      if (baseMinor <= 0) priceError = msg("请输入大于零的金额，最多两位小数");
      if (loss && baseMinor > 100_000_000_000_000) priceError = msg("金额超出范围");
    } catch (err) {
      priceError = err instanceof Error ? err.message : msg("金额超出范围");
    }
  }

  const award = loss ? api.lossAward(baseMinor, policy?.config) : 0;
  const quota = useLossQuotaReview(id, version, policyVersion, award, enabled && loss);
  const blocked = !enabled || busy || appraising || quota.blocked || !!priceError ||
    (editable && baseMinor <= 0) || (automatic && !appraised) ||
    (manual && !note.trim()) || (capital && !detail.purchase);

  function change(patch: Partial<Draft>) {
    setDraft({ ...current, ...patch });
    setError("");
  }

  async function approve() {
    if (blocked || submitting.current) return;
    const command = {
      action: "approve",
      id,
      version,
      corporation_id: item.corporation_id,
      note: note.trim() || msg("已批准"),
      manual_pricing: manual,
      ...(loss ? { loss_policy_version: policyVersion, loss_quota_consent: quota.consent } : {}),
      detail: { base_minor: baseMinor, discipline: false },
    };
    // Retrying an uncertain response must reuse the key for the same reviewed command.
    const body = JSON.stringify(command);
    if (request.current?.body !== body) {
      request.current = { body, key: crypto.randomUUID() };
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await api.post("commands", csrf, { ...command, request_key: request.current.key });
    } catch (err) {
      submitting.current = false;
      setBusy(false);
      setError(err instanceof Error ? err.message : msg("保存失败"));
      if (loss) quota.retry();
      return;
    }
    toast.success(msg("已批准"));
    done();
  }

  return {
    busy, blocked, approve, error, quota, manual, editable, price, priceError, award, note,
    setNote: (value: string) => change({ note: value }),
    setPrice(value: string) {
      quota.clear();
      change({ price: value });
    },
    setManual(value: boolean) {
      quota.clear();
      change({ manual: value, price: appraised ? String(appraised / 100) : "", note: "" });
    },
  };
}

export type CaseApproval = ReturnType<typeof useCaseApproval>;

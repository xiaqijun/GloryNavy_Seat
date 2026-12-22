import { FormInput } from "@/components/ui/form-fields";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiFetch, APIError, getData } from "@/lib/http";
import { msg } from "@/lib/i18n";
import { minor } from "@/modules/welfare/api";
import { FormDialog } from "@/components/ui/form-dialog";

type Config = { amount_minor: number; version: number };
const isConfig = (v: unknown): v is Config =>
  !!v &&
  typeof v === "object" &&
  "amount_minor" in v &&
  Number.isSafeInteger(v.amount_minor) &&
  Number(v.amount_minor) >= 0 &&
  "version" in v &&
  Number.isSafeInteger(v.version);
export function RewardSettings({
  csrf,
  close,
}: {
  csrf: string;
  close: () => void;
}) {
  const q = useQuery({
    queryKey: ["feedback", "reward-settings"],
    queryFn: ({ signal }) =>
      getData("/api/v1/feedback/reward-settings", isConfig, signal),
  });
  return (
    <ConfigForm
      config={q.isError ? undefined : q.data}
      loadError={q.error?.message}
      csrf={csrf}
      saved={close}
    />
  );
}

function initialDraft(config?: Config) {
  return {
    version: config?.version,
    amount: config ? String(config.amount_minor / 100) : "",
    key: crypto.randomUUID(),
  };
}

function ConfigForm({
  config,
  loadError,
  csrf,
  saved,
}: {
  config?: Config;
  loadError?: string;
  csrf: string;
  saved: () => void;
}) {
  // Keep the drawer (and its original opener) mounted while the request loads.
  // Only a different revision invalidates the draft and its request key.
  const [draft, setDraft] = useState(() => initialDraft(config));
  if (draft.version !== config?.version) setDraft(initialDraft(config));
  const { amount, key } = draft;
  const value = (() => {
    try {
      return minor(amount);
    } catch {
      return NaN;
    }
  })();
  const mutation = useMutation({
    mutationKey: ["feedback", "reward-settings", config?.version],
    mutationFn: async (version: number) => {
      const r = await apiFetch("/api/v1/feedback/reward-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({
          amount_minor: value,
          version,
          request_key: key,
        }),
      });
      const result = await r.json();
      if (!r.ok)
        throw new APIError(
          result?.error?.message || msg("请求失败，请重试"),
          r.status,
        );
    },
    onSuccess: saved,
  });
  return (
    <FormDialog
      presentation="drawer"
      title={msg("反馈奖励设置")}
      className="feedback-form"
      close={saved}
      busy={mutation.isPending}
      disabled={!Number.isSafeInteger(value) || value < 0 || value > 1e12}
      showSubmit={!!config}
      onSubmit={() => {
        if (config) mutation.mutate(config.version);
      }}
    >
      {loadError ? (
        <p role="alert">{loadError}</p>
      ) : !config ? (
        <p role="status">{msg("正在读取")}</p>
      ) : (
        <>
          <label>
            {msg("采纳奖励 / 果壳币")}
            <FormInput
              inputMode="decimal"
              value={amount}
              disabled={mutation.isPending}
              onChange={(e) => {
                setDraft({
                  ...draft,
                  amount: e.target.value,
                  key: crypto.randomUUID(),
                });
                mutation.reset();
              }}
            />
          </label>
          <p>{msg("设为 0 不发放奖励")}</p>
          {amount !== "" && !Number.isSafeInteger(value) && (
            <p role="alert">{msg("金额最多保留两位小数")}</p>
          )}
          {Number.isSafeInteger(value) && value > 1e12 && (
            <p role="alert">{msg("金额超出范围")}</p>
          )}
          {mutation.isError && <p role="alert">{mutation.error.message}</p>}
        </>
      )}
    </FormDialog>
  );
}

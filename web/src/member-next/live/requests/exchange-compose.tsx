import { useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RewardSummary } from "@/components/reward-summary";
import { FormInput } from "@/components/ui/form-fields";
import { FormSelect } from "@/components/ui/form-select";
import { APIError } from "@/lib/http";
import { msg } from "@/lib/i18n";
import { getContext, write } from "@/modules/exchange/api";
import { getShop, isClaimed } from "@/modules/exchange/rewards-api";
import {
  maxRewardUnits,
  scaledReward,
} from "@/modules/exchange/reward-quantity";
import { Button, Modal } from "../../ui";
import { listedShop } from "../operations/records";
import { formatNumber } from "../queue";
import { Failure, Loading } from "../shared";

type Props = {
  kind: "exchange";
  user: string;
  csrf: string;
  initial: URLSearchParams;
  onClose: () => void;
  onBack: () => void;
  onSuccess: (id: string) => void;
  draft: unknown;
  onDraft: (value: unknown) => void;
};
type Submission = { fingerprint: string; key: string };
type Draft = {
  kind: "exchange";
  user: string;
  rewardId: string;
  recipient: string;
  units: string;
  last?: Submission;
};

const required = (
  <span className="ac-required" aria-hidden="true">
    *
  </span>
);

export function ExchangeCompose({
  kind,
  user,
  csrf,
  initial,
  onClose,
  onBack,
  onSuccess,
  draft,
  onDraft,
}: Props) {
  const id = useId();
  const previous = draft as Draft | undefined;
  const saved =
    previous?.kind === kind && previous.user === user ? previous : undefined;
  const [rewardId, setReward] = useState(
    saved?.rewardId ?? initial.get("reward") ?? initial.get("reward_id") ?? "",
  );
  const [recipient, setRecipient] = useState(
    saved?.recipient ??
      initial.get("recipient") ??
      initial.get("recipient_id") ??
      "",
  );
  const [units, setUnits] = useState(saved?.units ?? "1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unconfirmed, setUnconfirmed] = useState("");
  const client = useQueryClient();
  const pending = useRef(false);
  const last = useRef(saved?.last);

  const context = useQuery({
    queryKey: ["exchange", "context", user],
    queryFn: ({ signal }) => getContext(signal),
    retry: false,
  });
  const catalog = useQuery({
    queryKey: ["exchange", "listed", user],
    queryFn: ({ signal }) => listedShop((after) => getShop(after, signal)),
    retry: false,
  });
  const shop = catalog.data;
  const characters =
    context.data?.characters.filter(
      (c) => !c.account_id || c.account_id === user,
    ) ?? [];
  // Pin the initial choices so a catalog refresh cannot silently substitute a
  // different reward or character when the original selection disappears.
  if (!rewardId && shop?.rewards[0]) setReward(shop.rewards[0].id);
  if (!recipient && characters[0]) setRecipient(characters[0].id);
  const reward = shop?.rewards.find((r) => r.id === rewardId);
  const validReceiver = characters.some((c) => c.id === recipient);
  const count = Number(units);
  const limit = shop && reward ? maxRewardUnits(reward, shop) : 0;
  const issue =
    !shop || !reward
      ? ""
      : !reward.stock
        ? msg("已兑完")
        : !shop.isk_per_coin
          ? msg("管理员尚未配置果壳币价值")
          : !reward.coins_minor
            ? msg("待定价")
            : shop.available_minor < reward.coins_minor
              ? msg("果壳币余额不足")
              : !limit
                ? msg("该奖励暂不可兑换")
                : !/^\d+$/.test(units) ||
                    !Number.isSafeInteger(count) ||
                    count < 1 ||
                    count > limit
                  ? msg("请输入 1–{0} 之间的整数", formatNumber(limit))
                  : "";
  const claim =
    reward && shop
      ? {
          reward_id: reward.id,
          reward_version: reward.version,
          rate_version: shop.version,
          recipient_id: recipient,
          units: count,
        }
      : null;
  const fingerprint = JSON.stringify(claim);
  const lockInputs = busy || !!unconfirmed;
  const canSubmit =
    (!unconfirmed || unconfirmed === fingerprint) &&
    !!reward &&
    validReceiver &&
    !issue &&
    context.isSuccess &&
    catalog.isSuccess &&
    !context.isFetching &&
    !catalog.isFetching &&
    !busy;
  const retry = () => {
    void context.refetch();
    void catalog.refetch();
  };
  async function submit() {
    if (!canSubmit || !claim || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    let order: string;
    try {
      // A retry of the same quote must reuse its key if the response was lost.
      if (last.current?.fingerprint !== fingerprint)
        last.current = { fingerprint, key: crypto.randomUUID() };
      const result = await write(
        "/rewards/claim",
        csrf,
        { ...claim, request_key: last.current.key },
        isClaimed,
      );
      order = result.id;
    } catch (cause) {
      // A new catalogue or rate version changes the request fingerprint. Never
      // generate a fresh key while an earlier charge is still uncertain.
      if (
        cause instanceof APIError &&
        cause.status >= 400 &&
        cause.status < 500 &&
        cause.status !== 408
      ) {
        setUnconfirmed("");
        setError(cause.message);
      } else {
        setUnconfirmed(fingerprint);
        setError(msg("提交结果未知，请先刷新记录核对"));
        void client.invalidateQueries({ queryKey: ["requests", user] });
      }
      if (cause instanceof APIError && [403, 404, 409].includes(cause.status))
        retry();
      return;
    } finally {
      pending.current = false;
      setBusy(false);
    }
    onSuccess(order);
  }
  return (
    <Modal
      title={msg("奖励兑换")}
      className="ac-compose"
      size="form"
      close={onClose}
      busy={busy}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (unconfirmed) {
                onClose();
                return;
              }
              onDraft({
                kind,
                user,
                rewardId,
                recipient,
                units,
                last: last.current,
              } satisfies Draft);
              onBack();
            }}
          >
            {unconfirmed ? msg("返回列表") : msg("上一步")}
          </Button>
          <Button
            type="submit"
            form={id}
            disabled={!canSubmit}
            aria-busy={busy}
          >
            {msg("确认兑换")}
          </Button>
        </>
      }
    >
      {context.isError || catalog.isError ? (
        <Failure error={context.error ?? catalog.error} retry={retry} />
      ) : !context.data || !shop ? (
        <Loading />
      ) : !characters.length ? (
        <p role="status">{msg("没有可用角色")}</p>
      ) : !shop.rewards.length ? (
        <p role="status">{msg("暂无可兑换奖励")}</p>
      ) : (
        <form
          className="ac-compose-form"
          id={id}
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="ac-compose-field">
            <span>
              {msg("兑换奖励")}
              {required}
            </span>
            <FormSelect
              label={msg("兑换奖励")}
              required
              value={reward?.id ?? ""}
              placeholder={msg("请选择奖励")}
              disabled={lockInputs}
              options={shop.rewards.map((r) => ({
                value: r.id,
                label: r.name || "#" + r.type_id,
              }))}
              onValueChange={(v) => {
                setReward(v);
                setError("");
              }}
            />
            {!reward && (
              <small role="alert">{msg("奖励已下架，请重新选择")}</small>
            )}
          </div>
          <div className="ac-compose-grid">
            <div className="ac-compose-field">
              <span>
                {msg("接收角色")}
                {required}
              </span>
              <FormSelect
                label={msg("接收角色")}
                required
                value={validReceiver ? recipient : ""}
                placeholder={msg("请选择角色")}
                disabled={lockInputs}
                options={characters.map((c) => ({
                  value: c.id,
                  label: c.name,
                }))}
                onValueChange={(v) => {
                  setRecipient(v);
                  setError("");
                }}
              />
              {!validReceiver && (
                <small role="alert">{msg("该角色已不可用，请重新选择")}</small>
              )}
            </div>
            <label className="ac-compose-field">
              <span className="ac-field-title">
                {msg("兑换份数")}
                {required}
                <small aria-live="polite">
                  {msg("可兑换 {0}", formatNumber(limit))}
                </small>
              </span>
              <FormInput
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                max={limit}
                required
                disabled={lockInputs || !limit}
                value={units}
                onChange={(e) => {
                  setUnits(e.target.value);
                  setError("");
                }}
                aria-label={msg("兑换份数")}
                aria-invalid={!!issue}
                aria-describedby={issue ? id + "-limit" : undefined}
              />
              {issue && (
                <small role="alert" id={id + "-limit"}>
                  {issue}
                </small>
              )}
            </label>
          </div>
          <dl className="ac-compose-facts" aria-live="polite">
            <div>
              <dt>{msg("可用果壳币")}</dt>
              <dd>{formatNumber(shop.available_minor / 100)}</dd>
            </div>
            <div>
              <dt>{msg("扣除果壳币")}</dt>
              <dd>
                {reward && !issue
                  ? formatNumber((reward.coins_minor * count) / 100)
                  : "—"}
              </dd>
            </div>
            {reward && !issue && !reward.content && reward.quantity > 1 && (
              <div>
                <dt>{msg("物品数量")}</dt>
                <dd>{formatNumber(reward.quantity * count)}</dd>
              </div>
            )}
          </dl>
          {reward?.content && !issue && (
            <RewardSummary
              compact
              rewards={scaledReward(reward.content, count)}
            />
          )}
          {error && <p role="alert">{error}</p>}
        </form>
      )}
    </Modal>
  );
}

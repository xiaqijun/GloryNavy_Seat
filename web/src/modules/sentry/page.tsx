import { FormInput } from "@/components/ui/form-fields";
import { Distribution } from "@/member-next/live/distribution";
import { msg, getLocale } from "@/lib/i18n";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import { RefreshCw, Copy, Coins, Clock3, Settings2, CircleCheck, CircleOff } from "lucide-react";
import { useSession } from "@/modules/identity";
import { Button } from "@/components/ui/button";
import { IconAction } from "@/components/ui/icon-action";
import { FormDialog } from "@/components/ui/form-dialog";
import { Switch } from "@/components/ui/forms";
import { useToast } from "@/components/ui/toast-context";
import { PageHeading } from "@/components/ui/workspace";
import * as api from "./api";
import { ConnectionSettingsButton } from "./connection-settings";
import "./sentry.css";
import { mergeUsageRecords, type UsageRecord } from "./usage-merge";

const date = (value: string) =>
  value ? new Date(value).toLocaleString(getLocale(), { hour12: false }) : "—";

const coins = (minor: number) =>
  (minor / 100).toLocaleString(getLocale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const duration = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes > 0 ? `${minutes}${msg("分钟")} ${rest}${msg("秒")}` : `${rest}${msg("秒")}`;
};

export default function SentryPage() {
  const session = useSession();
  if (session.isError) return <p role="alert">{session.error.message}</p>;
  if (!session.data) return <p role="status">{msg("正在读取")}</p>;
  if (!session.data.session) return <Navigate to="/" replace />;
  return <Workspace csrf={session.data.session.csrf_token} />;
}

export function Workspace({ csrf, member = false }: { csrf: string; member?: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  // Keep the protected list response in page memory so copying remains
  // available after a query refresh; create/rotate responses update it too.
  const secrets = useRef<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const autoCreateStarted = useRef(false);
  const requestKey = useRef(crypto.randomUUID());
  const q = useQuery({ queryKey: ["sentry", "keys"], queryFn: ({ signal }) => api.list(signal) });
  const create = useMutation({
    mutationFn: () => api.create(csrf, "默认预警密钥", ["monitor", "alert"], requestKey.current),
    onSuccess: (key) => {
      autoCreateStarted.current = true;
      requestKey.current = crypto.randomUUID();
      if (key.secret) secrets.current[key.id] = key.secret;
      setCopied(null);
      void queryClient.invalidateQueries({ queryKey: ["sentry", "keys"] });
    },
    onError: () => {
      autoCreateStarted.current = true;
      void queryClient.invalidateQueries({ queryKey: ["sentry", "keys"] });
    },
  });
  const rotate = useMutation({
    mutationFn: (id: string) => api.rotate(csrf, id),
    onSuccess: (key, previousID) => {
      delete secrets.current[previousID];
      if (key.secret) secrets.current[key.id] = key.secret;
      queryClient.setQueryData<api.Keys>(["sentry", "keys"], (current) => ({
        items: current ? current.items.map((item) => item.id === previousID ? key : item) : [key],
      }));
      setCopied(null);
      void queryClient.invalidateQueries({ queryKey: ["sentry", "keys"] });
    },
  });
  const items = q.isSuccess ? q.data.items : [];
  useEffect(() => {
    for (const key of q.data?.items ?? []) {
      if (key.secret) secrets.current[key.id] = key.secret;
    }
  }, [q.data]);
  useEffect(() => {
    if (!member && !q.isLoading && !q.isError && items.length === 0 && !create.isPending && !create.isError && !autoCreateStarted.current) {
      autoCreateStarted.current = true;
      create.mutate();
    }
  }, [member, create, items.length, q.isError, q.isLoading]);

  const retryAutoCreate = () => {
    // Retrying a failed response must resume the same provisioning operation.
    if (!create.isPending) create.mutate();
  };

  const refreshKey = (id: string) => {
    setCopied(null);
    rotate.mutate(id);
  };

  const copySecret = async (id: string, value: string) => {
    if (!navigator.clipboard?.writeText) {
      toast.error(msg("当前浏览器不支持复制"));
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      setCopied(id);
      toast.success(msg("密钥已复制"));
    } catch {
      toast.error(msg("复制失败，请手动复制"));
    }
  };

  const copyCardSecret = (id: string) => {
    const value = items.find((key) => key.id === id)?.secret || secrets.current[id];
    if (value) {
      void copySecret(id, value);
      return;
    }
    toast.info(msg("旧密钥未保存完整内容，请手动更新一次，之后可随时复制"));
  };

  return (
    <div className="sentry-page">
      {!member && <PageHeading title={msg("预警平台")} className="sentry-heading" />}
      {rotate.error && <p role="alert">{rotate.error.message}</p>}
      {q.isError && <div className="sentry-state" role="alert">{q.error.message}<Button variant="outline" onClick={() => void q.refetch()}>{msg("重试")}</Button></div>}
      {q.isSuccess && create.isError && (!items.length || items[0].status === "sync_error") && <div className="sentry-state" role="alert"><span>{create.error.message || msg("密钥准备失败")}</span><Button variant="outline" onClick={retryAutoCreate}>{msg("重试")}</Button></div>}
      <AlertUsagePanel member={member} csrf={csrf} keyActions={<>
{member && q.isSuccess && !items.length && !create.isError && <Button disabled={create.isPending || create.isSuccess} onClick={() => create.mutate()}>{msg("创建预警密钥")}</Button>}
      {items.map((key) => <span className="sentry-key-actions" key={key.id} role="group" aria-label={key.name || key.prefix}>
        {items.length > 1 && <strong>{key.name || key.prefix}</strong>}
        <Button variant="outline" disabled={key.status !== "active" || rotate.isPending} onClick={() => copyCardSecret(key.id)} aria-label={msg("复制密钥")}><Copy aria-hidden="true" />{msg(copied === key.id ? "已复制" : "复制密钥")}</Button>
        <Button onClick={() => refreshKey(key.id)} disabled={key.status !== "active" || rotate.isPending} aria-busy={rotate.isPending}><RefreshCw aria-hidden="true" />{msg("更新密钥")}</Button>
      </span>)}
    </>} />
    </div>
  );
}

function AlertUsagePanel({ csrf, keyActions, member }: { csrf: string; keyActions: ReactNode; member: boolean }) {
  const [kind, setKind] = useState("all");
  const [before, setBefore] = useState("");
  const usage = useQuery({
    queryKey: ["sentry", "alert-usage"],
    queryFn: ({ signal }) => api.usage(signal),
    refetchInterval: 60_000,
  });
  const page = useQuery({
    queryKey: ["sentry", "alert-consumptions", before],
    queryFn: ({ signal }) =>
      api.consumptions(
        {
          before,
        },
        signal,
      ),
    refetchInterval: 60_000,
  });
  const pricing = useQuery({
    queryKey: ["sentry", "time-pricing"],
    queryFn: ({ signal }) => api.timePricing(signal),
    refetchInterval: 60_000,
  });
  const rewards = useQuery({
    queryKey: ["sentry", "monitor-rewards"],
    queryFn: ({ signal }) => api.monitorRewards(signal),
    refetchInterval: 60_000,
  });
  const [pricingEditing, setPricingEditing] = useState(false);
  const refresh = () => {
    void usage.refetch();
    void pricing.refetch();
    void page.refetch();
    void rewards.refetch();
  };
  // Only consumption has a cursor. Do not repeat the newest rewards on older pages.
  const rows = mergeUsageRecords(page.data?.items ?? [], before ? [] : (rewards.data?.items ?? [])).filter((row) =>
    kind === "all" || (kind === "cost" ? row.charge_minor > 0 : row.reward_minor > 0),
  );
  const hourlyPrice = (minor?: number) => minor != null && (minor > 0 || !!pricing.data?.version) ? `${coins(minor)} ${msg("币")}/${msg("小时")}` : "—";
  return (
    <section className="sentry-usage" aria-labelledby="sentry-usage-title">
      <div className="sentry-usage-heading">
        <div className="sentry-title-actions">
          <h2 id="sentry-usage-title">{msg("预警果壳币消费")}</h2>
          <IconAction label={msg("刷新消费记录")} disabled={usage.isFetching || page.isFetching || rewards.isFetching} onClick={refresh}>
            <RefreshCw size={18} aria-hidden="true" />
          </IconAction>
        </div>
        <div className="sentry-usage-actions">
          {keyActions}
          <div className="sentry-usage-settings">
            <ConnectionSettingsButton csrf={csrf} />
            {pricing.data?.can_edit && !pricingEditing ? (
              <Button variant="outline" onClick={() => setPricingEditing(true)}>
                <Settings2 aria-hidden="true" />
                {msg("配置收费")}
                <ChargingIndicator enabled={pricing.data.charging_enabled} />
              </Button>
            ) : pricing.data ? (
              <ChargingIndicator enabled={pricing.data.charging_enabled} />
            ) : null}
          </div>
        </div>
      </div>
      {usage.isError ? (
        <div className="sentry-state" role="alert">
          <span>{usage.error.message}</span>
          <Button variant="outline" onClick={refresh}>{msg("重试")}</Button>
        </div>
      ) : usage.data ? (
        <>
          <div className="sentry-usage-summary">
            <UsageMetric icon={<Coins aria-hidden="true" />} label={msg("可用果壳币")} value={coins(usage.data.available_minor)} />
            <UsageMetric icon={<Clock3 aria-hidden="true" />} label={msg("预警消费价格")} value={hourlyPrice(pricing.data?.alert_hourly_price_minor)} unit="" />
            <UsageMetric icon={<Clock3 aria-hidden="true" />} label={msg("监控奖励价格")} value={hourlyPrice(pricing.data?.monitor_hourly_reward_minor)} unit="" />
            <UsageMetric icon={<Coins aria-hidden="true" />} label={msg("预警累计净消费")} value={coins(usage.data.alert_settled_minor)} />
            <UsageMetric icon={<Coins aria-hidden="true" />} label={msg("监控奖励")} value={coins(usage.data.monitor_reward_minor)} />
          </div>
        </>
      ) : (
        <p className="sentry-usage-loading" role="status">{msg("正在读取")}</p>
      )}
      {pricing.isError ? (
        <p className="sentry-usage-error" role="alert">{pricing.error.message}</p>
      ) : pricing.data ? (
        pricingEditing && pricing.data.can_edit && <AlertPricingPanel pricing={pricing.data} csrf={csrf} editing={pricingEditing} setEditing={setPricingEditing} />
      ) : (
        <p className="sentry-usage-loading" role="status">{msg("正在读取收费配置")}</p>
      )}
      <div className={member ? "mn-card mt-usage-records" : undefined}>
      {member && <div className="mn-segments" role="group" aria-label={msg("流水类型")}>
        {[["all", msg("全部")], ["cost", msg("预警消费")], ["reward", msg("监控奖励")]].map(([id, label]) =>
          <button type="button" key={id} aria-pressed={kind === id} onClick={() => { setKind(id); setBefore(""); }}>{label}</button>
        )}
      </div>}
      {page.isError || rewards.isError ? (
        <p className="sentry-usage-error" role="alert">{(page.error || rewards.error)?.message}</p>
      ) : page.isPending || rewards.isPending ? (
        <p className="sentry-usage-loading" role="status">{msg("正在读取")}</p>
      ) : !rows.length ? (
        <p className="sentry-usage-empty">{msg("暂无消费或奖励记录")}</p>
      ) : (
        <div className="sentry-consumption-list">
          {rows.map((record) => (
            <UsageRecordRow key={`${record.system_key}:${record.started_at}:${record.ended_at}`} item={record} />
          ))}
        </div>
      )}
      {kind !== "reward" && (before || page.data?.next_cursor) && (
        <div className="sentry-usage-pagination">
          <Button variant="outline" disabled={!before} onClick={() => setBefore("")}>{msg("返回最新")}</Button>
          <Button variant="outline" disabled={!page.data?.next_cursor} onClick={() => setBefore(page.data?.next_cursor || "")}>{msg("更早记录")}</Button>
        </div>
      )}
      </div>
      {member && page.isSuccess && rewards.isSuccess &&
        <Distribution title={msg("时长") + " · " + msg("小时")} points={rows.slice().reverse().map(row => ({
          label: row.system_name + " " + date(row.started_at), value: row.duration_seconds / 3600,
        }))} />}
    </section>
  );
}

function ChargingIndicator({ enabled }: { enabled: boolean }) {
  const label = enabled ? msg("收费已启用") : msg("收费开关未启用");
  return (
    <span className={`sentry-charging-indicator ${enabled ? "is-on" : "is-off"}`} aria-label={label} title={label}>
      {enabled ? <CircleCheck size={16} aria-hidden="true" /> : <CircleOff size={16} aria-hidden="true" />}
    </span>
  );
}

function AlertPricingPanel({ pricing: initial, csrf, editing, setEditing }: { pricing: api.TimePricing; csrf: string; editing: boolean; setEditing: (value: boolean) => void }) {
  const client = useQueryClient();
  // The submitted version must match the values the editor was opened with.
  const [pricing] = useState(initial);
  const chargingId = useId();
  const [alertPrice, setAlertPrice] = useState((pricing.alert_hourly_price_minor / 100).toFixed(2));
  const [monitorPrice, setMonitorPrice] = useState((pricing.monitor_hourly_reward_minor / 100).toFixed(2));
  const [chargingEnabled, setChargingEnabled] = useState(pricing.charging_enabled);
  const save = useMutation({
    mutationFn: () => api.updateTimePricing(csrf, {
      alert_hourly_price_minor: Math.round(Number(alertPrice) * 100),
      monitor_hourly_reward_minor: Math.round(Number(monitorPrice) * 100),
      version: pricing.version,
      // A missing service connection can make the effective state differ from the stored switch.
      ...(chargingEnabled !== pricing.charging_enabled ? { charging_enabled: chargingEnabled } : {}),
    }),
    onSuccess: () => {
      setEditing(false);
      void client.invalidateQueries({ queryKey: ["sentry", "time-pricing"] });
      void client.invalidateQueries({ queryKey: ["sentry", "alert-usage"] });
    },
  });
  const valid = /^\d+(\.\d{1,2})?$/.test(alertPrice) && Number(alertPrice) > 0 && Number(alertPrice) <= 10000000000 &&
    /^\d+(\.\d{1,2})?$/.test(monitorPrice) && Number(monitorPrice) >= 0 && Number(monitorPrice) <= 10000000000;
  return (
    <>
      {editing && pricing.can_edit && (
        <FormDialog
          title={msg("预警收费配置")}
          close={() => setEditing(false)}
          busy={save.isPending}
          disabled={!valid}
          submitLabel={msg("保存收费配置")}
          className="sentry-pricing-form"
          onSubmit={() => save.mutate()}
        >
          <div className="sentry-pricing-switch">
            <Switch id={chargingId} checked={chargingEnabled} onChange={setChargingEnabled} disabled={save.isPending} />
            <label htmlFor={chargingId}>{msg("启用预警收费")}</label>
          </div>
          <label><span>{msg("预警消费价格（果壳币/小时）")}</span><FormInput autoFocus type="number" min={0.01} max={10000000000} step={0.01} value={alertPrice} onChange={(event) => setAlertPrice(event.target.value)} required /></label>
          <label><span>{msg("监控奖励价格（果壳币/小时）")}</span><FormInput type="number" min={0} max={10000000000} step={0.01} value={monitorPrice} onChange={(event) => setMonitorPrice(event.target.value)} required /></label>
          {save.isError && <p role="alert">{save.error.message}</p>}
        </FormDialog>
      )}
    </>
  );
}

function UsageMetric({ icon, label, value, unit = msg("币") }: { icon: ReactNode; label: string; value: string; unit?: string }) {
  return <div className="sentry-usage-metric"><span className="sentry-usage-metric-icon">{icon}</span><span>{label}</span><strong>{value}{unit && <small> {unit}</small>}</strong></div>;
}

function UsageRecordRow({ item }: { item: UsageRecord }) {
  const label = item.charge_state === "reserved" ? msg("暂占") : item.charge_state === "settled" ? msg("已结算") : item.charge_state === "released" ? msg("已释放") : item.charge_state === "refunded" ? msg("已退款") : undefined;
  return <article className={`sentry-consumption-row${item.reward_minor > 0 && item.charge_minor === 0 ? " is-reward" : ""}`}>
    <div className="sentry-consumption-main">
      <div><strong>{date(item.started_at)}</strong><span>{duration(item.duration_seconds)} · {item.system_name}</span></div>
      <div className="sentry-consumption-amount">
        {item.charge_minor > 0 && <strong className={item.charge_returned ? "is-returned" : ""}>{item.charge_returned ? "+" : "−"}{coins(item.charge_minor)} {msg("币")}</strong>}
        {item.reward_minor > 0 && <strong className="is-returned">+{coins(item.reward_minor)} {msg("币")}</strong>}
        {label && <span className={`sentry-consumption-state is-${item.charge_state}`}>{label}</span>}
        {item.reward_minor > 0 && <span className="sentry-consumption-state is-settled">{msg("已奖励")}</span>}
      </div>
    </div>
  </article>;
}

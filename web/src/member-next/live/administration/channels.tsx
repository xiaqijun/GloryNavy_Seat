import { FormChoice } from "@/components/ui/form-choice";
import { FormInput } from "@/components/ui/form-fields";
import { DeliveryGrid } from "@/modules/reminder/delivery-grid";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Bot, Mail, Send, Settings2 } from "lucide-react";
import { msg } from "@/lib/i18n";
import * as mail from "@/modules/reminder/api";
import * as smtp from "@/modules/reminder/email-api";
import * as qq from "@/modules/reminder/qq-structure-api";
import { Editor, Records } from "@/modules/reminder/page";
import {
  QQStructure,
  QQStructureEditor,
} from "@/modules/reminder/qq-structure";
import {
  QQBotSettings,
  QQGroupSettings,
} from "@/modules/community/qq-group-settings";
import { useToast } from "@/components/ui/toast-context";
import { type MemberNavigation } from "../../navigation";
import {
  Button,
  DetailDrawer,
  Panel,
  Status,
  StateBlock,
  Select,
} from "../../ui";
import { useBusinessParams } from "../operations/params";
import { Failure, Loading, Refresh } from "../shared";
import { moveFocus } from "../../keyboard";

type Actor = { user: string; csrf: string };
export default function Channels({
  user,
  csrf,
  bot,
  nav,
}: Actor & { bot: boolean; nav: MemberNavigation }) {
  const { params, patch } = useBusinessParams();
  const building =
    nav.byPath.has("/community") && nav.byPath.has("/structures");
  const tabs = [
    { id: "eve", label: msg("游戏内邮件") },
    { id: "email", label: msg("邮箱推送") },
  ];
  if (building) tabs.push({ id: "qq", label: msg("QQ群建筑提醒") });
  const selected = tabs.find((v) => v.id === params.get("channel")) ?? tabs[0];
  if (bot)
    return (
      <div className="ma-page ma-bot">
        <QQBotSettings compact userID={user} csrf={csrf} />
        <div className="ma-split">
          <QQGroupSettings compact userID={user} csrf={csrf} />
          {building && (
            <div className="reminder-page">
              <QQStructure settingsOnly user={user} csrf={csrf} />
            </div>
          )}
        </div>
        {building && (
          <div className="reminder-page mt-qq-history">
            <DeliveryLog user={user} csrf={csrf} group events={[]} />
          </div>
        )}
      </div>
    );
  return (
    <div className="ma-page mt-channels">
      <div className="ma-row">
        <div
          role="group"
          aria-label={msg("提醒渠道")}
          className="mn-card mt-channel-choices"
          onKeyDown={(event) =>
            moveFocus(event, "button[aria-pressed]", "horizontal")
          }
        >
          {tabs.map(({ id, label }) => (
            <ChannelChoice
              key={id}
              user={user}
              id={id}
              label={label}
              selected={selected.id === id}
              pick={() => patch({ channel: id === "eve" ? "" : id, error: "" })}
            />
          ))}
        </div>
        {selected.id === "qq" && (
          <Link className="mn-link" to="/community">
            {msg("QQ 机器人")} ↗
          </Link>
        )}
      </div>
      <Channel
        key={selected.id}
        user={user}
        csrf={csrf}
        id={selected.id}
        label={selected.label}
        callback={params.has("error")}
      />
    </div>
  );
}
function ChannelChoice({
  id,
  user,
  label,
  selected,
  pick,
}: {
  id: string;
  user: string;
  label: string;
  selected: boolean;
  pick: () => void;
}) {
  const Icon = id === "eve" ? Send : id === "email" ? Mail : Bot;
  const { data } = useQuery({
    queryKey:
      id === "qq"
        ? ["community", "qq-structure", user]
        : ["reminder", id === "eve" ? "settings" : "email-settings", user],
    queryFn: async ({ signal }) =>
      id === "qq"
        ? qq.settings(signal)
        : id === "eve"
          ? mail.settings(signal)
          : smtp.settings(signal),
    staleTime: 15000,
  });
  return (
    <button type="button" aria-pressed={selected} onClick={pick}>
      <span className="ma-channel-icon"><Icon size={20} aria-hidden="true" /></span>
      <strong>{label}</strong>
      {data && (
        <Status tone={data.enabled ? "mint" : "plain"}>
          {data.enabled ? msg("已启用") : msg("已停用")}
        </Status>
      )}
    </button>
  );
}

function Channel({
  user,
  csrf,
  id,
  label,
  callback,
}: Actor & { id: string; label: string; callback: boolean }) {
  const eve = useQuery({
    queryKey: ["reminder", "settings", user],
    queryFn: ({ signal }) => mail.settings(signal),
    enabled: id === "eve",
  });
  const email = useQuery({
    queryKey: ["reminder", "email-settings", user],
    queryFn: ({ signal }) => smtp.settings(signal),
    enabled: id === "email",
  });
  const group = useQuery({
    queryKey: ["community", "qq-structure", user],
    queryFn: ({ signal }) => qq.settings(signal),
    enabled: id === "qq",
  });
  const query = id === "eve" ? eve : id === "qq" ? group : email;
  const [editing, edit] = useState(id === "eve" && callback);
  const saving = useIsMutating() > 0;
  if (query.isPending) return <Loading />;
  if (query.isError)
    return <Failure error={query.error} retry={() => void query.refetch()} />;
  const config = query.data;
  const unconfigured =
    "sender_id" in config &&
    (config.status === "not_configured" || !config.sender_id || config.sender_id === "0");
  const name =
    "sender_id" in config
      ? unconfigured
        ? ""
        : config.sender_name ||
          config.characters.find((c) => c.id === config.sender_id)?.name ||
          `#${config.sender_id}`
      : "sender" in config
        ? config.sender
        : config.corporation_name;
  const details = "sender_id" in config
    ? [
        [msg("发件角色"), name],
        [msg("当前状态"), unconfigured ? msg("未配置") :
          config.status === "ready" ? msg("已就绪") : msg("需要授权发信")],
      ]
    : "sender" in config
      ? [[msg("发件邮箱"), name], ["SMTP", config.host && `${config.host} · ${config.port}`]]
      : [[msg("军团"), name], [msg("群 OpenID"), config.group_openid],
          [msg("官方 QQ Bot"), config.bot_ready ? msg("已就绪") : msg("未就绪")]];
  if ("events" in config) {
    details.push([msg("提醒类型"), `${config.events.length} / ${config.available_events.length}`]);
  }
  return (
    <>
      <section className="mn-card ma-summary" aria-label={label}>
        {details.map(([key, value]) => (
          <div key={key} className="ma-channel-field">
            <small>{key}</small>
            <b>{value || msg("未配置")}</b>
          </div>
        ))}
        <div className="ma-actions">
          <Refresh pending={query.isFetching} onClick={() => void query.refetch()} />
          <Button variant="outline" onClick={() => edit(true)}>
            <Settings2 />
            {msg("渠道设置")}
          </Button>
        </div>
      </section>
      <div className="reminder-page">
        {id === "eve" && eve.data ? (
          <Records filterable user={user} csrf={csrf} events={eve.data.available_events} />
        ) : (
          <DeliveryLog
            user={user}
            csrf={csrf}
            group={id === "qq"}
            events={email.data?.available_events ?? []}
          />
        )}
      </div>
      {editing && (
        <DetailDrawer
          title={msg("渠道设置")}
          busy={saving}
          close={() => edit(false)}
        >
          <div className="ma-channel reminder-page">
            {id === "eve" && eve.data && (
              <Editor
                key={eve.data.revision}
                initial={eve.data}
                onSaved={() => edit(false)}
                user={user}
                csrf={csrf}
              />
            )}
            {id === "email" && email.data && (
              <EmailForm
                key={email.data.revision}
                user={user}
                csrf={csrf}
                initial={email.data}
                done={() => edit(false)}
              />
            )}
            {id === "qq" && group.data && (
              <QQStructureEditor
                key={group.data.revision}
                settingsOnly
                initial={group.data}
                onSaved={() => edit(false)}
                user={user}
                csrf={csrf}
              />
            )}
          </div>
        </DetailDrawer>
      )}
    </>
  );
}
function EmailForm({
  user,
  csrf,
  initial,
  done,
}: Actor & { initial: smtp.EmailSettings; done: () => void }) {
  const { available_events, secret_configured, ...settings } = initial;
  const [value, set] = useState({ ...settings, secret: "" });
  const client = useQueryClient(),
    toast = useToast();
  const accountChanged =
    secret_configured &&
    (value.host.trim() !== initial.host ||
      value.username.trim() !== initial.username);
  const needsSecret = !secret_configured || accountChanged;
  const save = useMutation({
    mutationFn: () =>
      smtp.saveSettings(
        {
          ...value,
          host: value.host.trim(),
          username: value.username.trim(),
          sender: value.sender.trim(),
        },
        csrf,
      ),
    onSuccess: (next) => {
      client.setQueryData(["reminder", "email-settings", user], next);
      toast.success(msg("已保存"));
      done();
    },
  });
  return (
    <form
      className="ma-email"
      onSubmit={(e) => {
        e.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <label>
        {msg("SMTP 服务器")}
        <FormInput
          value={value.host}
          required={value.enabled}
          onChange={(e) => set({ ...value, host: e.target.value })}
        />
      </label>
      <div className="ma-actions">
        <label>
          {msg("端口")}
          <FormInput
            type="number"
            required
            min={1}
            max={65535}
            value={value.port || ""}
            onChange={(e) => set({ ...value, port: Number(e.target.value) })}
          />
        </label>
        <label>
          {msg("加密方式")}
          <Select
            label={msg("加密方式")}
            options={["TLS", "STARTTLS"].map((label) => ({
              label,
              value: label,
            }))}
            value={value.implicit_tls ? "TLS" : "STARTTLS"}
            onValueChange={(v) => set({ ...value, implicit_tls: v === "TLS" })}
          />
        </label>
      </div>
      <label>
        {msg("发件账号")}
        <FormInput
          autoComplete="off"
          value={value.username}
          required={value.enabled}
          onChange={(e) => set({ ...value, username: e.target.value })}
        />
      </label>
      <label>
        {msg("发件邮箱")}
        <FormInput
          type="email"
          value={value.sender}
          required={value.enabled}
          onChange={(e) => set({ ...value, sender: e.target.value })}
        />
      </label>
      <label>
        {msg("SMTP 授权码")}
        <FormInput
          autoComplete="new-password"
          type="password"
          required={value.enabled && needsSecret}
          value={value.secret}
          onChange={(e) => set({ ...value, secret: e.target.value })}
          placeholder={
            accountChanged
              ? msg("请重新填写授权码")
              : secret_configured
                ? msg("已配置，留空保持不变")
                : ""
          }
        />
      </label>
      {accountChanged && !value.secret && (
        <p role="status">
          {msg("更换服务器或发件账号后，请重新填写 SMTP 授权码")}
        </p>
      )}
      <fieldset className="reminder-events">
        <legend>{msg("提醒类型")}</legend>
        <div className="ma-actions">
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              set({ ...value, events: available_events.map((e) => e.id) })
            }
          >
            {msg("全选")}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => set({ ...value, events: [] })}
          >
            {msg("清空")}
          </Button>
        </div>
        <div className="reminder-event-grid">
          {available_events.map((e) => (
            <FormChoice
              key={e.id}
              className="reminder-toggle"
              type="checkbox"
              checked={value.events.includes(e.id)}
              onChange={(isChecked) =>
                set({
                  ...value,
                  events: isChecked
                    ? [...value.events, e.id]
                    : value.events.filter((id) => id !== e.id),
                })
              }
            >
              {msg(e.name)}
            </FormChoice>
          ))}
        </div>
      </fieldset>
      {save.error && <p role="alert">{save.error.message}</p>}
      <div className="ma-row">
        <FormChoice
          className="reminder-toggle"
          type="switch"
          checked={value.enabled}
          onChange={(isChecked) => set({ ...value, enabled: isChecked })}
        >
          {msg("启用推送")}
        </FormChoice>
        <Button
          type="submit"
          disabled={
            save.isPending ||
            (value.enabled &&
              (!value.events.length || (needsSecret && !value.secret)))
          }
        >
          {msg("保存")}
        </Button>
      </div>
    </form>
  );
}
const states: Record<string, string> = {
  pending: "等待发送",
  sending: "发送中",
  sent: "已发送",
  failed: "发送失败",
  rejected: "发送失败",
  unknown: "结果待确认",
  obsolete: "已失效",
  retry_requested: "等待重试",
};
function DeliveryLog({
  user,
  csrf,
  group,
  events,
}: Actor & { group: boolean; events: mail.ReminderEvent[] }) {
  const key = group
    ? ["community", "qq-structure-deliveries", user]
    : ["reminder", "email-deliveries", user];
  const records = useQuery<(smtp.EmailDelivery | qq.QQStructureDelivery)[]>({
    queryKey: key,
    queryFn: ({ signal }) =>
      group ? qq.deliveries(signal) : smtp.deliveries(signal),
    refetchInterval: 30000,
  });
  const retry = useMutation({
    mutationFn: (id: string) => smtp.retry(id, csrf),
    onSuccess: async () => {
      await records.refetch();
    },
  });
  const rows = records.data?.map((item) => {
    const common = { id: item.id, createdAt: item.created_at };
    if ("body" in item) {
      return {
        ...common,
        body: item.body,
        statusLabel: msg(states[item.status] ?? "结果待确认"),
        status:
          msg(states[item.status] ?? "结果待确认") +
          (item.error_code ? " (" + item.error_code + ")" : ""),
      };
    }
    return {
      ...common,
      recipient: item.recipient,
      statusLabel: msg(states[item.state] ?? "结果待确认"),
      event: msg(events.find((e) => e.id === item.event)?.name ?? "提醒"),
      count: item.notice_count,
      status: (
        <>
          {msg(states[item.state] ?? "结果待确认")}
          {item.state === "failed" && item.reason === "context_changed" && (
            <span className="reminder-reason">{msg("收件人或待办已变化")}</span>
          )}
        </>
      ),
      action:
        item.state === "failed" ? (
          <Button
            type="button"
            variant="outline"
            aria-label={msg("重试发给 {0} 的提醒", item.recipient)}
            disabled={retry.isPending}
            onClick={() => retry.mutate(item.id)}
          >
            {msg("重试")}
          </Button>
        ) : null,
    };
  });
  const label = group ? msg("QQ群发送记录") : msg("邮箱发送记录");
  return (
    <Panel
      title={label}
      actions={
        <Refresh
          pending={records.isFetching}
          onClick={() => void records.refetch()}
        />
      }
    >
      {records.isError ? (
        <Failure error={records.error} retry={() => void records.refetch()} />
      ) : records.isPending ? (
        <Loading />
      ) : !rows?.length ? (
        <StateBlock state="empty" title={msg("暂无发送记录")} />
      ) : (
        <DeliveryGrid filterable group={group} label={label} rows={rows} />
      )}
      {retry.error && <p role="alert">{retry.error.message}</p>}
    </Panel>
  );
}

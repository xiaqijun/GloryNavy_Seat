import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Bot, Mail, Send, Settings2 } from "lucide-react";
import { msg, getLocale } from "@/lib/i18n";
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
      <Icon size={20} />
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
  const name =
    "sender_id" in config
      ? config.sender_name ||
        config.characters.find((c) => c.id === config.sender_id)?.name
      : "sender" in config
        ? config.sender
        : config.corporation_name;
  const events = "events" in config ? config.events.length : undefined;
  return (
    <>
      <div className="mn-card ma-summary">
        <div>
          <b>{label}</b>
          <Status tone={config.enabled ? "mint" : "plain"}>
            {config.enabled ? msg("已启用") : msg("已停用")}
          </Status>
        </div>
        <span>{name || msg("未配置")}</span>
        {events !== undefined && (
          <span>
            {msg("提醒类型")} · {events}
          </span>
        )}
        <Button variant="outline" onClick={() => edit(true)}>
          <Settings2 />
          {msg("渠道设置")}
        </Button>
      </div>
      <div className="reminder-page">
        {id === "eve" && eve.data ? (
          <Records user={user} csrf={csrf} events={eve.data.available_events} />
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
        <input
          value={value.host}
          required={value.enabled}
          onChange={(e) => set({ ...value, host: e.target.value })}
        />
      </label>
      <div className="ma-actions">
        <label>
          {msg("端口")}
          <input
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
        <input
          autoComplete="off"
          value={value.username}
          required={value.enabled}
          onChange={(e) => set({ ...value, username: e.target.value })}
        />
      </label>
      <label>
        {msg("发件邮箱")}
        <input
          type="email"
          value={value.sender}
          required={value.enabled}
          onChange={(e) => set({ ...value, sender: e.target.value })}
        />
      </label>
      <label>
        {msg("SMTP 授权码")}
        <input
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
            <label key={e.id} className="reminder-toggle">
              <input
                type="checkbox"
                checked={value.events.includes(e.id)}
                onChange={(ev) =>
                  set({
                    ...value,
                    events: ev.target.checked
                      ? [...value.events, e.id]
                      : value.events.filter((id) => id !== e.id),
                  })
                }
              />
              {msg(e.name)}
            </label>
          ))}
        </div>
      </fieldset>
      {save.error && <p role="alert">{save.error.message}</p>}
      <div className="ma-row">
        <label className="reminder-toggle">
          <input
            type="checkbox"
            checked={value.enabled}
            onChange={(e) => set({ ...value, enabled: e.target.checked })}
          />
          {msg("启用推送")}
        </label>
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
  const headers = group
    ? [msg("时间"), msg("内容"), msg("状态")]
    : [
        msg("时间"),
        msg("收件人"),
        msg("提醒类型"),
        msg("数量"),
        msg("状态"),
        msg("操作"),
      ];
  const cells = (
    item: smtp.EmailDelivery | qq.QQStructureDelivery,
  ): ReactNode[] => {
    const date = new Date(item.created_at).toLocaleString(getLocale());
    if ("body" in item)
      return [
        date,
        item.body,
        msg(states[item.status] ?? "结果待确认") +
          (item.error_code ? " (" + item.error_code + ")" : ""),
      ];
    return [
      date,
      item.recipient,
      msg(events.find((e) => e.id === item.event)?.name ?? "提醒"),
      item.notice_count,
      <span key="state">
        {msg(states[item.state] ?? "结果待确认")}
        {item.state === "failed" && item.reason === "context_changed" && (
          <span className="reminder-reason">{msg("收件人或待办已变化")}</span>
        )}
      </span>,
      item.state === "failed" ? (
        <Button
          key={item.id}
          type="button"
          variant="outline"
          aria-label={msg("重试发给 {0} 的提醒", item.recipient)}
          disabled={retry.isPending}
          onClick={() => retry.mutate(item.id)}
        >
          {msg("重试")}
        </Button>
      ) : (
        "—"
      ),
    ];
  };
  return (
    <Panel
      title={group ? msg("QQ群发送记录") : msg("邮箱发送记录")}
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
      ) : !records.data.length ? (
        <StateBlock state="empty" title={msg("暂无发送记录")} />
      ) : (
        <div className="reminder-table-scroll qq-structure-records">
          <table className="reminder-table">
            <thead>
              <tr>
                {headers.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {records.data.map((d) => (
                <tr key={d.id}>
                  {cells(d).map((cell, i) => (
                    <td key={headers[i]} data-label={headers[i]}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {retry.error && <p role="alert">{retry.error.message}</p>}
    </Panel>
  );
}

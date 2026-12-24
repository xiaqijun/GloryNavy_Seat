import { FormChoice } from "@/components/ui/form-choice";
import { FormInput } from "@/components/ui/form-fields";
import { msg } from "@/lib/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Globe, KeyRound, Plus, Save, Trash2, UsersRound } from "lucide-react";
import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast-context";
import { IconAction } from "@/components/ui/icon-action";
import { getAccountAccess } from "@/modules/access/api";
import {
  getQQBotSettings,
  getQQGroupSettings,
  saveQQBotSettings,
  saveQQGroupSettings,
  validQQJoinURL,
  type QQBotSettings as QQBotSettingsData,
  type QQGroupSetting,
} from "./api";

export function QQGroupSettings({ userID, csrf, compact = false }: { userID: string; csrf: string; compact?: boolean }) {
  const access = useQuery({
    queryKey: ["access", "me", userID],
    queryFn: ({ signal }) => getAccountAccess(signal),
  });
  const settings = useQuery({
    queryKey: ["community", "qq-group-settings"],
    queryFn: ({ signal }) => getQQGroupSettings(signal),
    enabled: access.data?.administrator === true,
  });
  if (!access.data?.administrator) return null;
  if (settings.error) return <div role="alert"><p className="login-error">{settings.error.message}</p><Button variant="outline" onClick={() => void settings.refetch()}>{msg("重试")}</Button></div>;
  if (!settings.data) return <p role="status">{msg("正在加载")}</p>;
  const key = JSON.stringify(settings.data.items);
  const editor = <QQGroupSettingsEditor key={key} initial={settings.data.items} csrf={csrf} />;
  if (!compact) return editor;
  return <section className="mn-card mt-group">
    <h2>{msg("QQ 入群审批")} <small>{settings.data.items.length}</small></h2>
    <ol className="ma-admission-steps">
      <li>{msg("填写绑定码")}</li>
      <li>{msg("核对军团身份")}</li>
      <li>{msg("审批入群")}</li>
    </ol>
    <div className="mt-group-rows">
      {settings.data.items.map(item => <div key={item.group_openid} className="mt-group-row">
        <UsersRound size={18} aria-hidden="true" />
        <div><b>{item.label || msg("未配置")}</b><small>{item.group_openid}</small></div>
        <span data-enabled={item.enabled}>{item.enabled ? msg("已启用") : msg("已停用")}</span>
      </div>)}
    </div>
    <details><summary>{msg("管理员配置")}</summary>{editor}</details>
  </section>;
}

export function QQBotSettings({ userID, csrf, compact = false }: { userID: string; csrf: string; compact?: boolean }) {
  const access = useQuery({
    queryKey: ["access", "me", userID],
    queryFn: ({ signal }) => getAccountAccess(signal),
  });
  const settings = useQuery({
    queryKey: ["community", "qq-bot-settings"],
    queryFn: ({ signal }) => getQQBotSettings(signal),
    enabled: access.data?.administrator === true,
  });
  if (access.isPending) return <p role="status">{msg("正在加载")}</p>;
  if (access.error) return <p role="alert" className="login-error">{access.error.message}</p>;
  if (!access.data?.administrator) return <p role="alert">{msg("仅管理员可访问")}</p>;
  if (settings.error) return <div role="alert"><p className="login-error">{settings.error.message}</p><Button variant="outline" onClick={() => void settings.refetch()}>{msg("重试")}</Button></div>;
  if (!settings.data) return <p role="status">{msg("正在加载")}</p>;
  const key = settings.data.revision;
  const editor = <QQBotSettingsEditor key={key} initial={settings.data} csrf={csrf} />;
  if (!compact) return editor;
  return <details className="mn-card mt-bot-summary">
    <summary>
      <b><Bot size={22} aria-hidden="true" />{msg("官方 QQ Bot")}</b>
      <span>{msg("状态")}<b data-enabled={settings.data.enabled}>{settings.data.enabled ? msg("机器人已启用") : msg("机器人已停用")}</b></span>
      <span>{msg("AppID")}<b>{settings.data.app_id || "—"}</b></span>
      <span>{msg("接收方式：WebSocket")}<b>{settings.data.secret_configured ? msg("密钥已配置") : msg("尚未配置密钥")}</b></span>
      <strong>{msg("管理员配置")} ›</strong>
    </summary>
    {editor}
  </details>;
}

function QQBotSettingsEditor({ initial, csrf }: { initial: QQBotSettingsData; csrf: string }) {
  const client = useQueryClient();
  const toast = useToast();
  const [appID, setAppID] = useState(initial.app_id);
  const [apiBase, setAPIBase] = useState(initial.api_base);
  const [secret, setSecret] = useState("");
  const [enabled, setEnabled] = useState(initial.enabled);
  const save = useMutation({
    mutationFn: () => saveQQBotSettings({ app_id: appID, api_base: apiBase, secret, enabled, revision: initial.revision }, csrf),
    onSuccess: (next) => {
      setSecret("");
      client.setQueryData(["community", "qq-bot-settings"], next);
      void client.invalidateQueries({ queryKey: ["community", "qq-structure"] });
      toast.success(msg("QQ Bot 配置已保存"));
    },
  });
  const busy = save.isPending;
  return (
    <Card className="community-card qq-bot-settings-card">
      <CardContent className="community-content">
        <div className="account-section-heading">
          <div className="account-section-label">
            <Bot size={18} aria-hidden="true" />
            <h2>{msg("官方 QQ Bot")}</h2>
          </div>
          <span className={initial.enabled ? "status-chip success" : "status-chip muted"}>{initial.enabled ? msg("机器人已启用") : msg("机器人已停用")}</span>
        </div>
        <FormChoice className="qq-group-enabled" type="switch" checked={enabled} disabled={busy} onChange={(isChecked) => setEnabled(isChecked)}>{msg("启用")}</FormChoice>
        <div className="qq-bot-settings-grid">
          <div className="community-field">
            <label htmlFor="qq-bot-app-id"><KeyRound size={14} aria-hidden="true" />{msg("AppID")}</label>
            <FormInput id="qq-bot-app-id" value={appID} maxLength={128} disabled={busy} onChange={(event) => setAppID(event.target.value)} autoComplete="off" />
          </div>
          <div className="community-field">
            <label htmlFor="qq-bot-api-base"><Globe size={14} aria-hidden="true" />{msg("API 地址")}</label>
            <FormInput id="qq-bot-api-base" value={apiBase} maxLength={256} disabled={busy} onChange={(event) => setAPIBase(event.target.value)} autoComplete="url" />
          </div>
          <div className="community-field qq-bot-secret-field">
            <label htmlFor="qq-bot-secret"><KeyRound size={14} aria-hidden="true" />{msg("App Secret")}</label>
            <FormInput id="qq-bot-secret" type="password" value={secret} maxLength={512} disabled={busy} onChange={(event) => setSecret(event.target.value)} placeholder={initial.secret_configured ? msg("留空保持现有密钥") : msg("请输入密钥")} autoComplete="new-password" />
            <span className={initial.secret_configured ? "status-chip success" : "status-chip muted"}>
              {initial.secret_configured ? msg("密钥已配置") : msg("尚未配置密钥")}
            </span>
          </div>
        </div>
        <p>{msg("接收方式：WebSocket")}</p>
        <div className="community-form-actions">
          <Button type="button" size="sm" disabled={busy} onClick={() => save.mutate()}>
            <Save aria-hidden="true" />{busy ? msg("正在保存") : msg("保存 QQ 配置")}
          </Button>
        </div>
        {save.error && <p role="alert" className="login-error">{save.error.message}</p>}
        {save.error && <Button type="button" variant="outline" size="sm" onClick={() => void client.invalidateQueries({queryKey: ["community", "qq-bot-settings"]})}>{msg("重新读取")}</Button>}
      </CardContent>
    </Card>
  );
}

function QQGroupSettingsEditor({ initial, csrf }: { initial: QQGroupSetting[]; csrf: string }) {
  const client = useQueryClient();
  const toast = useToast();
  const [items, setItems] = useState(initial);
  const ids = items.map((item) => item.group_openid.trim());
  const errors = ids.map((id, index) => {
    if (!id || new TextEncoder().encode(id).length > 256) return msg("群 OpenID 格式无效");
    if (/^\d+$/.test(id)) return msg("请填写官方群 OpenID，不能使用数字群号");
    if (ids.indexOf(id) !== index) return msg("群 OpenID 不能重复");
    return "";
  });
  const invalidLinks = items.map(({ join_url }) => !!join_url?.trim() && !validQQJoinURL(join_url.trim()));
  const save = useMutation({
    mutationFn: async () => {
      const rows = items.map((row) => ({ ...row, join_url: row.join_url?.trim() || undefined }));
      const next = await saveQQGroupSettings(rows, csrf);
      if (rows.some((row) => row.join_url && !next.items.some((item) =>
        item.group_openid === row.group_openid.trim() && item.join_url === row.join_url
      ))) throw new Error(msg("服务未保存加群链接，请重新读取配置"));
      return next;
    },
    onSuccess: (next) => {
      client.setQueryData(["community", "qq-group-settings"], next);
      void client.invalidateQueries({ queryKey: ["community", "qq-group-options"] });
      toast.success(msg("QQ 群配置已保存"));
    },
  });
  const busy = save.isPending;
  return (
    <Card className="community-card qq-group-settings-card">
      <CardContent className="community-content">
        <div className="account-section-heading">
          <div className="account-section-label">
            <UsersRound size={18} aria-hidden="true" />
            <h2>{msg("QQ 入群审批")}</h2>
          </div>
          <span className="muted">{msg("管理员配置")}</span>
        </div>
        <p className="muted qq-group-settings-note">{msg("配置官方 QQ Bot 接收入群申请的群 OpenID；AppID 和密钥仍保存在服务端。")}</p>
        <div className="qq-group-settings-list">
          {items.map((item, index) => (
            <div className="qq-group-settings-row" key={index}>
              <div className="community-field">
                <label htmlFor={`qq-group-openid-${index}`}>{msg("群 OpenID")}</label>
                <FormInput
                  id={`qq-group-openid-${index}`}
                  value={item.group_openid}
                  aria-invalid={!!errors[index]}
                  aria-describedby={errors[index] ? `qq-group-error-${index}` : undefined}
                  maxLength={256}
                  disabled={busy}
                  onChange={(event) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, group_openid: event.target.value } : row))}
                  autoComplete="off"
                />
                {errors[index] && <span id={`qq-group-error-${index}`} role="alert">{errors[index]}</span>}
              </div>
              <div className="community-field">
                <label htmlFor={`qq-group-label-${index}`}>{msg("显示名称")}</label>
                <FormInput
                  id={`qq-group-label-${index}`}
                  value={item.label}
                  maxLength={128}
                  disabled={busy}
                  onChange={(event) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, label: event.target.value } : row))}
                  placeholder={msg("可选")}
                  autoComplete="off"
                />
              </div>
              <FormChoice
                className="qq-group-enabled"
                type="switch"
                checked={item.enabled}
                disabled={busy}
                onChange={(isChecked) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, enabled: isChecked } : row))}
              >
                {msg("启用")}
              </FormChoice>
              <IconAction label={msg("移除群配置")} disabled={busy} onClick={() => setItems((rows) => rows.filter((_, i) => i !== index))}>
                <Trash2 aria-hidden="true" />
              </IconAction>
              <div className="community-field col-span-full">
                <label htmlFor={`qq-group-join-url-${index}`}>{msg("QQ 加群链接")}</label>
                <FormInput
                  id={`qq-group-join-url-${index}`}
                  type="url"
                  aria-invalid={invalidLinks[index]}
                  aria-describedby={invalidLinks[index] ? `qq-group-link-error-${index}` : undefined}
                  value={item.join_url ?? ""}
                  maxLength={512}
                  disabled={busy}
                  onChange={(event) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, join_url: event.target.value } : row))}
                  placeholder="https://qm.qq.com/q/…"
                  autoComplete="off"
                />
                {invalidLinks[index] && <span id={`qq-group-link-error-${index}`} role="alert">{msg("请填写 QQ 分享的加群链接（https://qm.qq.com/q/…）")}</span>}
              </div>
            </div>
          ))}
        </div>
        <div className="community-form-actions">
          <Button type="button" variant="outline" size="sm" disabled={busy || items.length >= 100} onClick={() => setItems((rows) => [...rows, { group_openid: "", label: "", enabled: true }])}>
            <Plus aria-hidden="true" />{msg("添加群")}
          </Button>
          <Button type="button" size="sm" disabled={busy || errors.some(Boolean) || invalidLinks.some(Boolean)} onClick={() => save.mutate()}>
            <Save aria-hidden="true" />{busy ? msg("正在保存") : msg("保存配置")}
          </Button>
        </div>
        {save.error && <p role="alert" className="login-error">{save.error.message}</p>}
      </CardContent>
    </Card>
  );
}

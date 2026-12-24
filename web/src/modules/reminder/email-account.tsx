import { FormInput } from "@/components/ui/form-fields";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Mail } from "lucide-react";
import { Switch } from "@/components/ui/forms";
import { msg } from "@/lib/i18n";
import * as api from "./email-api";

export function EmailAccount({ user, csrf, compact = false }: { user: string; csrf: string; compact?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [address, setAddress] = useState(""); const [code, setCode] = useState(""); const [sent, setSent] = useState(false);
  const client = useQueryClient(); const key = ["reminder", "email-account", user];
  const q = useQuery({ queryKey: key, queryFn: ({ signal }) => api.account(signal) });
  const challenge = useMutation({ mutationFn: () => api.challenge(address.trim(), csrf), onSuccess: () => { setSent(true); void client.invalidateQueries({ queryKey: key }); } });
  const verify = useMutation({ mutationFn: () => api.verify(code.trim(), csrf), onSuccess: v => { client.setQueryData(key, v); setSent(false); setCode(""); setAddress(""); setEditing(false); } });
  const toggle = useMutation({ mutationFn: () => api.saveAccount(q.data!.revision, !q.data!.enabled, csrf), onSuccess: v => client.setQueryData(key, v) });
  const busy = challenge.isPending || verify.isPending || toggle.isPending;
  const showForm = !compact || editing;
  const error = q.error || challenge.error || verify.error || toggle.error;
  return (
    <Card>
      <CardContent className="reminder-config">
        <div className="reminder-title">
          <h2>{compact && <Mail size={18} aria-hidden />}{msg("邮箱提醒")}</h2>
          {compact ? (
            <Switch
              aria-label={msg("邮箱提醒")}
              checked={!!q.data?.enabled}
              disabled={busy || !q.data?.verified}
              onChange={() => toggle.mutate()}
            />
          ) : (
            <span className="muted">{q.data?.enabled ? msg("已启用") : msg("已停用")}</span>
          )}
        </div>
        {compact ? (
          q.isPending ? <p role="status">{msg("正在读取")}</p> : q.data && (
            <div className="lm-mail-summary">
              <small>{msg("收件邮箱")}</small>
              <strong>{q.data.verified ? q.data.email : msg("未设置")}</strong>
              <div>
                {q.data.verified && <span>{msg("已验证")}</span>}
                <Button
                  variant="link"
                  disabled={busy}
                  aria-expanded={showForm}
                  onClick={() => setEditing(!editing)}
                >
                  {showForm ? msg("收起") : q.data.verified ? msg("更换邮箱") : msg("验证邮箱")}
                </Button>
              </div>
            </div>
          )
        ) : q.data?.verified && <p>{q.data.email} · {msg("已验证")}</p>}
        {showForm && (
          <div className="reminder-controls">
            <div className="reminder-sender">
              <label htmlFor="email-address">{msg("收件邮箱")}</label>
              <FormInput id="email-address" type="email" value={address} disabled={busy} onChange={e => setAddress(e.target.value)} />
            </div>
            <Button variant="outline" disabled={busy || !address.trim()} onClick={() => challenge.mutate()}>{msg("发送验证码")}</Button>
          </div>
        )}
        {(sent || q.data?.pending_email) && (
          <div className="reminder-controls">
            <div className="reminder-sender">
              <label htmlFor="email-code">{msg("邮箱验证码")}</label>
              <FormInput id="email-code" inputMode="numeric" value={code} maxLength={8} disabled={busy} onChange={e => setCode(e.target.value)} />
            </div>
            <Button disabled={busy || code.length !== 8} onClick={() => verify.mutate()}>{msg("验证邮箱")}</Button>
          </div>
        )}
        {!compact && q.data?.verified && <Button variant="outline" disabled={busy} onClick={() => toggle.mutate()}>{q.data.enabled ? msg("停用邮箱提醒") : msg("启用邮箱提醒")}</Button>}
        {error && <p role="alert">{error.message}</p>}
        {compact && q.isError && <Button variant="outline" onClick={() => void q.refetch()}>{msg("重试")}</Button>}
      </CardContent>
    </Card>
  );
}

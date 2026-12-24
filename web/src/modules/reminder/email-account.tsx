import { FormInput } from "@/components/ui/form-fields";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Mail } from "lucide-react";
import { Switch } from "@/components/ui/forms";
import { msg } from "@/lib/i18n";
import * as api from "./email-api";

export function EmailAccount({
  user,
  csrf,
  compact = false,
}: {
  user: string;
  csrf: string;
  compact?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [entry, setEntry] = useState<{
    address: string;
    revision: string;
    code: string;
  } | null>(null);
  const client = useQueryClient();
  const key = ["reminder", "email-account", user];
  const q = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.account(signal),
  });
  const pending = q.isSuccess ? q.data.pending_email : "";
  const revision = q.data?.revision ?? "";
  const address = draft ?? pending;
  // Verification accepts only a code. A resend can replace the challenge even
  // for the same address, so never reuse input across account revisions.
  const code =
    entry?.address === pending && entry.revision === revision ? entry.code : "";
  const challenge = useMutation({
    mutationFn: () => api.challenge(address.trim(), csrf),
    // The server records a new address before attempting SMTP delivery.
    onSettled: async (_, error) => {
      await client.invalidateQueries({ queryKey: key });
      if (!error) setDraft(null);
    },
  });
  const verify = useMutation({
    mutationFn: () => api.verify(code, csrf),
    onSuccess: (v) => {
      client.setQueryData(key, v);
      setEntry(null);
      setDraft(null);
      setEditing(false);
    },
  });
  const toggle = useMutation({
    mutationFn: () => api.saveAccount(q.data!.revision, !q.data!.enabled, csrf),
    onSuccess: (v) => client.setQueryData(key, v),
  });
  const busy =
    q.isFetching || challenge.isPending || verify.isPending || toggle.isPending;
  const showForm = !compact || editing;
  const error = q.error || challenge.error || verify.error || toggle.error;
  const clearErrors = () => {
    if (challenge.isError) challenge.reset();
    if (verify.isError) verify.reset();
    if (toggle.isError) toggle.reset();
  };
  const changeEnabled = () => {
    clearErrors();
    toggle.mutate();
  };
  return (
    <Card>
      <CardContent className="reminder-config">
        <div className="reminder-title">
          <h2>
            {compact && <Mail size={18} aria-hidden />}
            {msg("邮箱提醒")}
          </h2>
          {compact ? (
            <Switch
              aria-label={msg("邮箱提醒")}
              checked={!!q.data?.enabled}
              disabled={busy || !q.isSuccess || !q.data.verified}
              onChange={changeEnabled}
            />
          ) : (
            <span className="muted">
              {q.data?.enabled ? msg("已启用") : msg("已停用")}
            </span>
          )}
        </div>
        {compact ? (
          q.isPending ? (
            <p role="status">{msg("正在读取")}</p>
          ) : (
            q.data && (
              <div className="lm-mail-summary">
                <small>{msg("收件邮箱")}</small>
                <strong>
                  {q.data.verified ? q.data.email : msg("未设置")}
                </strong>
                <div>
                  {q.data.verified && <span>{msg("已验证")}</span>}
                  <Button
                    variant="link"
                    disabled={busy}
                    aria-expanded={showForm}
                    onClick={() => setEditing(!editing)}
                  >
                    {showForm
                      ? msg("收起")
                      : q.data.verified || pending
                        ? msg("更换邮箱")
                        : msg("验证邮箱")}
                  </Button>
                </div>
              </div>
            )
          )
        ) : (
          q.data?.verified && (
            <p>
              {q.data.email} · {msg("已验证")}
            </p>
          )
        )}
        {showForm && (
          <div className="reminder-controls">
            <div className="reminder-sender">
              <label htmlFor="email-address">{msg("收件邮箱")}</label>
              <FormInput
                id="email-address"
                type="email"
                value={address}
                disabled={busy}
                onChange={(e) => {
                  clearErrors();
                  setEntry(null);
                  setDraft(e.target.value);
                }}
              />
            </div>
            <Button
              variant="outline"
              disabled={busy || !address.trim()}
              onClick={() => {
                clearErrors();
                setEntry(null);
                challenge.mutate();
              }}
            >
              {msg("发送验证码")}
            </Button>
          </div>
        )}
        {pending && address.trim() === pending && (
          <div className="reminder-controls">
            <div className="reminder-sender">
              <small id="email-target">
                {msg("待验证邮箱")} <bdi>{pending}</bdi>
              </small>
              <label htmlFor="email-code">{msg("邮箱验证码")}</label>
              <FormInput
                id="email-code"
                aria-describedby="email-target"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                maxLength={8}
                disabled={busy}
                onChange={(e) => {
                  clearErrors();
                  setEntry({
                    address: pending,
                    revision,
                    code: e.target.value,
                  });
                }}
              />
            </div>
            <Button
              disabled={busy || !/^[0-9]{8}$/.test(code)}
              onClick={() => verify.mutate()}
            >
              {msg("验证邮箱")}
            </Button>
          </div>
        )}
        {!compact && q.isSuccess && q.data.verified && (
          <Button variant="outline" disabled={busy} onClick={changeEnabled}>
            {q.data.enabled ? msg("停用邮箱提醒") : msg("启用邮箱提醒")}
          </Button>
        )}
        {error && <p role="alert">{error.message}</p>}
        {compact && q.isError && (
          <Button variant="outline" onClick={() => void q.refetch()}>
            {msg("重试")}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Copy, LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconAction } from "@/components/ui/icon-action";
import { useToast } from "@/components/ui/toast-context";
import { msg } from "@/lib/i18n";
import { createQQChallenge, getProfile, type QQChallenge } from "./api";

export function QQBinding({ userID, csrf }: { userID: string; csrf: string }) {
  const [challenge, setChallenge] = useState<QQChallenge>();
  const [expiredAt, setExpiredAt] = useState("");
  const generate = useMutation({
    mutationFn: () => createQQChallenge(csrf),
    onMutate: () => setChallenge(undefined),
    onSuccess: (next) => {
      setExpiredAt(Date.parse(next.expires_at) <= Date.now() ? next.expires_at : "");
      setChallenge(next);
    },
  });
  const expires = Date.parse(challenge?.expires_at ?? "");
  const expired = !!challenge && (!Number.isFinite(expires) || expiredAt === challenge.expires_at);
  const active = !!challenge && !expired;
  useEffect(() => {
    if (!challenge || !Number.isFinite(expires)) return;
    const timeout = window.setTimeout(() => setExpiredAt(challenge.expires_at), Math.max(0, expires - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [challenge, expires]);
  const confirmation = useQuery({
    queryKey: ["community", "profile", userID],
    queryFn: ({ signal }) => getProfile(signal),
    enabled: active,
    refetchInterval: active ? 3000 : false,
  });
  return (
    <div className="community-qq-binding">
      <Button type="button" variant="outline" disabled={generate.isPending} aria-busy={generate.isPending}
        onClick={() => generate.mutate()}>
        {generate.isPending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
        {challenge ? msg("重新生成") : msg("生成 QQ 绑定码")}
      </Button>
      {active && <QQVerificationCode code={challenge.code} />}
      {expired && <p role="status">{msg("绑定码已过期，请重新生成")}</p>}
      {generate.error && <p role="alert" className="login-error">{generate.error.message}</p>}
      {active && confirmation.isError && (
        <div className="community-qq-command" role="alert">
          <p>{msg("确认状态读取失败，请重试")}</p>
          <IconAction label={msg("刷新确认状态")} onClick={() => void confirmation.refetch()}>
            <RefreshCw aria-hidden="true" />
          </IconAction>
        </div>
      )}
    </div>
  );
}

export function QQVerificationCode({ code }: { code: string }) {
  const toast = useToast();
  return (
    <div className="community-qq-command">
      <code>{code}</code>
      <IconAction
        type="button"
        label={msg("复制验证码")}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            toast.success(msg("已复制"));
          } catch {
            toast.error(msg("复制失败，请手动复制"));
          }
        }}
      >
        <Copy aria-hidden="true" />
      </IconAction>
    </div>
  );
}

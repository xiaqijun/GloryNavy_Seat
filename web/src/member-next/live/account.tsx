import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import {
  Plus,
  Star,
  Unlink,
  LogOut,
  RefreshCw,
  UsersRound,
  ShieldCheck,
  ChevronRight,
  Check,
  CloudCheck,
} from "lucide-react";
import { msg, getLocale } from "@/lib/i18n";
import { useToast } from "@/components/ui/toast-context";
import { EveImage } from "@/components/eve-image";
import { IconAction } from "@/components/ui/icon-action";
import { getCharacters, changeCharacter, logout } from "@/modules/identity";
import type { Session } from "@/modules/identity/api";
import { MergeAccount } from "@/modules/identity/merge-account";
import { CommunityProfile } from "@/modules/community/profile-card";
import { EmailAccount } from "@/modules/reminder/email-account";
import { AuthorizationSummary } from "@/modules/access";
import type { AccountAccess } from "@/modules/access/api";
import { getEVEStatus, startCharacterFlow } from "@/modules/eve/api";
import { SyncRows } from "@/modules/eve/sync-rows";
import { useLoginError } from "@/modules/eve/use-login-error";
import { Panel, Status, StateBlock, Button, ConfirmDialog } from "../ui";
import { Failure, Loading, Refresh } from "./shared";
import { moveFocus } from "../keyboard";
import "@/modules/reminder/reminder.css";

export default function Account({
  session,
  access,
  modules,
}: {
  session: Session;
  access?: AccountAccess;
  modules: string[];
}) {
  const { user_id: user, csrf_token: csrf } = session;
  const [params, setParams] = useSearchParams();
  const callback = useLoginError(true);
  const toast = useToast();
  const client = useQueryClient();
  const [unlink, confirm] = useState("");
  const chars = useQuery({
    queryKey: ["identity", "characters", user],
    queryFn: ({ signal }) => getCharacters(signal),
    refetchOnMount: "always",
  });
  const status = useQuery({
    queryKey: ["eve", "status"],
    queryFn: ({ signal }) => getEVEStatus(signal),
  });
  const list = chars.isSuccess ? chars.data.characters : [];
  const selected =
    list.find((c) => c.id === params.get("character")) ??
    list.find((c) => c.is_main) ??
    list[0];
  const fact = (id: string) =>
    access?.characters.find((c) => c.character_id === id);
  const problem = (id: string) =>
    fact(id)?.state === "reauthorize" || fact(id)?.needs_authorization;
  const canAuthorize = !!(status.isSuccess && status.data.configured);
  const canRemove =
    selected &&
    !selected.is_main &&
    list.length > 1 &&
    list.some((c) => c.id !== selected.id && c.status === "active");
  const leave = async () => {
    await client.cancelQueries();
    // LiveApp unmounts the member shell and drops its queries. Clearing the
    // active session first would cause mounted observers to fetch again.
    client.setQueryData(["identity", "session"], {
      authenticated: false,
      session: null,
    });
    client.getMutationCache().clear();
    window.location.replace("/");
  };
  const exit = useMutation({
    mutationFn: () => logout(csrf),
    onSuccess: leave,
  });
  const change = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "main" | "unlink" }) =>
      changeCharacter(id, action, csrf),
    onSuccess: async (_, v) => {
      confirm("");
      if (v.action === "unlink" && v.id === session.character.id) {
        await leave();
        return;
      }
      if (v.action === "unlink") setParams({}, { replace: true });
      toast.success(
        v.action === "main" ? msg("主角色已更新") : msg("角色已解绑"),
      );
      await client.cancelQueries();
      client.removeQueries({ type: "inactive" });
      await client.invalidateQueries();
    },
  });
  const authorize = useMutation({
    mutationFn: (id?: string) => startCharacterFlow(csrf, id),
  });
  const authority = (id: string) => {
    if (problem(id)) return msg("需要完成 EVE 授权");
    switch (fact(id)?.state) {
      case "ready":
        return msg("正常");
      case "stale":
        return msg("快照已过期");
      case "retry":
        return msg("稍后重试");
      case "pending":
        return msg("等待同步");
      default:
        return "—";
    }
  };
  const syncTime = (id: string) => {
    const at = Date.parse(fact(id)?.synced_at ?? "");
    return Number.isFinite(at)
      ? new Date(at).toLocaleString(getLocale(), {
          dateStyle: "short",
          timeStyle: "short",
        })
      : "—";
  };
  const busy = change.isPending || exit.isPending || authorize.isPending;
  const error = exit.error ?? change.error ?? authorize.error;
  const refresh = () => {
    void chars.refetch();
    void status.refetch();
    void client.invalidateQueries({ queryKey: ["access", "me", user] });
  };
  const active = selected?.status === "active";
  const header = selected && (
    <div className="lm-character-title">
      <EveImage id={selected.id} kind="character" className="lm-portrait" />
      <span>
        <h2>{selected.name}</h2>
        <small>#{selected.id}</small>
      </span>
      {selected.is_main && <Status tone="gold">{msg("主角色")}</Status>}
      <div className="lm-controls">
        {!selected.is_main && (
          <IconAction
            label={msg("设为主角色")}
            disabled={
              busy ||
              !active ||
              !!problem(selected.id) ||
              (!access && !!status.data?.corporation_roles)
            }
            onClick={() => change.mutate({ id: selected.id, action: "main" })}
          >
            <Star />
          </IconAction>
        )}
        <Button
          variant="outline"
          disabled={busy || !active || !canAuthorize}
          onClick={() => authorize.mutate(selected.id)}
        >
          <RefreshCw />
          {msg("更新角色授权")}
        </Button>
        {canRemove && (
          <IconAction
            label={msg("解绑")}
            disabled={busy}
            onClick={() => {
              change.reset();
              confirm(selected.id);
            }}
          >
            <Unlink />
          </IconAction>
        )}
      </div>
    </div>
  );
  return (
    <div className="lm-account">
      {callback && <p role="alert">{callback}</p>}
      {params.get("merged") === "1" && <p role="status">{msg("账号已合并")}</p>}
      {!unlink && error && <p role="alert">{error.message}</p>}
      <div className="lm-account-grid">
        <aside className="account-settings lm-profile">
          {modules.includes("community.qq-admin") && (
            <CommunityProfile userID={user} csrf={csrf} />
          )}
          {modules.includes("reminder.manage") && (
            <EmailAccount user={user} csrf={csrf} compact />
          )}
          {access && (
            <section className="mn-card mt-roles">
              <h2>
                <ShieldCheck size={18} aria-hidden />
                {msg("平台角色")}
              </h2>
              {access.administrator && <span>{msg("管理员")}</span>}
              {access.site_roles.map((role) => (
                <span key={role.id}>{role.name}</span>
              ))}
              {!access.administrator && !access.site_roles.length && (
                <span>{msg("未分配角色")}</span>
              )}
            </section>
          )}
        </aside>
        <Panel
          className="lm-roster"
          title={
            <>
              <UsersRound size={18} aria-hidden />
              {msg("绑定角色")}{" "}
              <small>{chars.isSuccess ? list.length : "—"}</small>
            </>
          }
          actions={
            <div className="lm-character-actions">
              <div className="lm-toolbar">
                <div className="lm-controls">
                  <MergeAccount csrf={csrf} disabled={busy || !canAuthorize} />
                  <Button
                    disabled={busy || !canAuthorize}
                    onClick={() => authorize.mutate(undefined)}
                  >
                    <Plus />
                    {msg("添加角色")}
                  </Button>
                </div>
                <div className="lm-controls">
                  <Refresh
                    pending={busy || chars.isFetching || status.isFetching}
                    onClick={refresh}
                  />
                  <IconAction
                    label={msg("退出登录")}
                    disabled={busy}
                    onClick={() => exit.mutate()}
                  >
                    <LogOut />
                  </IconAction>
                </div>
              </div>
            </div>
          }
        >
          {chars.isPending ? (
            <Loading />
          ) : chars.isError ? (
            <Failure error={chars.error} retry={chars.refetch} />
          ) : !list.length ? (
            <StateBlock state="empty" title={msg("暂无绑定角色")} />
          ) : (
            <div
              role="group"
              aria-label={msg("选择查看角色")}
              onKeyDown={(event) => moveFocus(event, "button[aria-pressed]")}
            >
              <div className="lm-identity-columns" aria-hidden="true">
                <span>{msg("游戏角色")}</span>
                <span>{msg("军团")}</span>
                <span>{msg("ESI 授权")}</span>
                <span>{msg("最近同步")}</span>
              </div>
              {list.map((c) => (
                <button
                  key={c.id}
                  disabled={busy}
                  aria-pressed={selected?.id === c.id}
                  onClick={() => {
                    change.reset();
                    authorize.reset();
                    setParams({ character: c.id });
                  }}
                >
                  <EveImage kind="character" id={c.id} className="lm-avatar" />
                  <span>
                    <b>{c.name}</b>
                    {c.is_main && (
                      <small className="lm-main-badge">
                        <Star size={14} aria-hidden />
                        {msg("主角色")}
                      </small>
                    )}
                  </span>
                  <span>{fact(c.id)?.corporation?.name || "—"}</span>
                  <span>
                    <Status
                      tone={
                        c.status === "blocked" || problem(c.id)
                          ? "gold"
                          : fact(c.id)?.state === "ready" &&
                              c.status === "active"
                            ? "mint"
                            : "plain"
                      }
                    >
                      {c.status === "blocked"
                        ? msg("身份待确认")
                        : authority(c.id)}
                    </Status>
                  </span>
                  <small className="mt-character-date">{syncTime(c.id)}</small>
                  {selected?.id === c.id && <Check size={18} aria-hidden />}
                </button>
              ))}
            </div>
          )}
        </Panel>
        <div className="lm-character" id="character-details">
          {status.isError ? (
            <Failure error={status.error} retry={status.refetch} />
          ) : status.isPending ? (
            <Loading />
          ) : (
            selected && (
              <>
                {selected.status === "blocked" && (
                  <p role="alert">{msg("身份待确认，请联系管理员。")}</p>
                )}
                {status.data.corporation_roles &&
                active &&
                modules.includes("access.management") ? (
                  <AuthorizationSummary
                    key={selected.id}
                    userID={user}
                    characterID={selected.id}
                    identityHeader={header}
                    rolesInProfile={!!access}
                    onReauthorize={() => authorize.mutate(selected.id)}
                    submitting={authorize.isPending}
                    disabled={busy || !canAuthorize}
                    syncContent={
                      <div className="lm-esi-summary">
                        <h3>
                          <CloudCheck size={17} aria-hidden />
                          {msg("ESI 授权")}
                        </h3>
                        <span>{authority(selected.id)}</span>
                        <small>
                          {msg("最近同步")} {syncTime(selected.id)}
                        </small>
                      </div>
                    }
                  />
                ) : (
                  <div className="mn-card">{header}</div>
                )}
                {status.data.corporation_roles &&
                  active &&
                  modules.includes("access.management") && (
                    <details
                      className="mn-card lm-sync-details"
                      key={`sync-${selected.id}`}
                    >
                      <summary>{msg("ESI 同步")}</summary>
                      <SyncRows
                        characterID={selected.id}
                        userID={user}
                        csrf={csrf}
                      />
                    </details>
                  )}
              </>
            )
          )}
          {modules.includes("system.help") && (
            <Link className="lm-account-help" to="/help?topic=account">
              {msg("登录与绑定角色")}
              <ChevronRight size={16} aria-hidden />
            </Link>
          )}
        </div>
      </div>
      {canRemove && unlink === selected.id && (
        <ConfirmDialog
          title={msg("解绑") + " " + selected.name + "？"}
          description={
            msg("将移除此角色的本站授权和数据访问。") +
            " " +
            (selected.id === session.character.id
              ? msg("本次登录也会退出。")
              : msg("其他角色不受影响。"))
          }
          busy={change.isPending}
          error={change.error?.message}
          confirmLabel={msg("确认解绑")}
          onClose={() => {
            change.reset();
            confirm("");
          }}
          onConfirm={() => change.mutate({ id: unlink, action: "unlink" })}
        />
      )}
    </div>
  );
}

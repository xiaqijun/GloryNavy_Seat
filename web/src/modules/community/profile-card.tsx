import { FormInput } from "@/components/ui/form-fields";
import { msg } from "@/lib/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useRef } from "react";
import {
  MessageCircle,
  AtSign,
  UsersRound,
  Pencil,
  RefreshCw,
  LoaderCircle,
  ExternalLink,
} from "lucide-react";
import { getModuleCatalog } from "@/app/catalog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { IconAction } from "@/components/ui/icon-action";
import { APIError } from "@/lib/http";
import { useToast } from "@/components/ui/toast-context";
import { Select } from "@/components/ui/select";
import { QQBinding, QQVerificationCode } from "./qq-binding";
import {
  getProfile,
  saveProfile,
  validateDetails,
  type Profile,
  type Binding,
  createQQGroupApplication,
  getQQGroupApplication,
  type QQGroupApplication,
  type QQGroupApplicationChallenge,
  getQQGroupOptions,
  type QQGroupSetting,
  validQQJoinURL,
} from "./api";

export function CommunityProfile({
  userID,
  csrf,
}: {
  userID: string;
  csrf: string;
}) {
  const catalog = useQuery({
    queryKey: ["host", "modules"],
    queryFn: ({ signal }) => getModuleCatalog(signal),
  });
  if (!catalog.data?.some((m) => m.id === "community" && m.api_version === 1))
    return null;
  return <ProfileCard key={userID} userID={userID} csrf={csrf} />;
}
function ProfileCard({ userID, csrf }: { userID: string; csrf: string }) {
  const client = useQueryClient();
  const toast = useToast();
  const key = ["community", "profile", userID];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getProfile(signal),
  });
  const [editing, setEditing] = useState(false);
  const [reload, setReload] = useState(0);
  const editButton = useRef<HTMLButtonElement>(null);
  const [selectedGroup, setSelectedGroup] = useState("");
  const groupOptions = useQuery({
    queryKey: ["community", "qq-group-options", userID],
    queryFn: ({ signal }) => getQQGroupOptions(signal),
    enabled: !!query.data?.qq.value,
  });
  const options = groupOptions.data?.items ?? [];
  const targetGroup = options.length === 1 ? options[0].group_openid : options.find((option) => option.group_openid === selectedGroup)?.group_openid ?? "";
  const groupApplication = useQuery({
    queryKey: ["community", "qq-group-application", userID, targetGroup],
    queryFn: ({ signal }) => getQQGroupApplication(targetGroup, signal),
    retry: false,
    enabled: !!query.data?.qq.value && !!targetGroup,
    refetchInterval: ({ state }) => {
      const status = state.data?.status ?? "";
      return ["pending", "waiting_membership", "approving", "approved"].includes(status) ? 5_000 : false;
    },
  });
  const groupApply = useMutation({
    mutationFn: (groupOpenID: string) => createQQGroupApplication(csrf, groupOpenID),
    onSuccess: ({ code: _code, ...application }) => {
      client.setQueryData(["community", "qq-group-application", userID, application.group_openid], application);
    },
  });
  const groupBound = groupApplication.data?.status === "bound";
  useEffect(() => {
    if (groupBound) void client.invalidateQueries({ queryKey: ["community", "profile", userID] });
  }, [client, groupBound, userID]);
  const p = query.data;
  return (
    <Card className="community-card">
      <CardContent className="community-content">
        <div className="account-section-heading">
          <div className="account-section-label">
            <UsersRound size={18} aria-hidden="true" />
            <h2>{msg("社区资料")}</h2>
          </div>
          {p?.complete && !editing && (
            <IconAction
              label={msg("修改社区资料")}
              ref={editButton}
              onClick={() => {
                setEditing(true);
              }}
            >
              <Pencil aria-hidden="true" />
            </IconAction>
          )}
        </div>
        {query.isPending ? (
          <div
            role="status"
            aria-label={msg("正在读取社区资料")}
            className="community-loading"
          >
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          </div>
        ) : query.isError && !p ? (
          <div className="account-feedback" role="alert">
            <p>{msg("社区资料读取失败，请重试。")}</p>
            <IconAction
              label={msg("重新读取社区资料")}
              onClick={() => void query.refetch()}
            >
              <RefreshCw aria-hidden="true" />
            </IconAction>
          </div>
        ) : p && (editing || !p.complete) ? (
          <ProfileEditor
            key={reload}
            profile={p}
            csrf={csrf}
            onCancel={p.complete ? () => setEditing(false) : undefined}
            onReload={async () => {
              const result = await query.refetch();
              if (result.error) throw result.error;
              setReload((n) => n + 1);
            }}
            onSaved={async (saved) => {
              client.setQueryData(key, saved);
              setEditing(false);
              toast.success(msg("资料已保存"));
              requestAnimationFrame(() => editButton.current?.focus());
              groupApply.reset();
              await Promise.all([
                client.invalidateQueries({ queryKey: ["community", "qq-group-application", userID] }),
                client.invalidateQueries({ queryKey: ["access"] }),
              ]);
            }}
          />
        ) : (
          p && (
            <>
              <div className="community-bindings">
                <div>
                  <BindingSummary label="QQ" binding={p.qq} icon="qq" />
                  {p.qq.value && p.qq.confirmation !== "confirmed" && (
                    <QQBinding key={p.qq.version} userID={userID} csrf={csrf} />
                  )}
                </div>
                <BindingSummary label={msg("昵称")} binding={p.kook} icon="nickname" />
              </div>
              {p.qq.value && groupOptions.isError && (
                <p role="alert">{groupOptions.error.message} <Button variant="outline" size="sm" onClick={() => void groupOptions.refetch()}>{msg("重试")}</Button></p>
              )}
              {p.qq.value && targetGroup && groupApplication.isError && (
                <p role="alert">{groupApplication.error.message} <Button variant="outline" size="sm" onClick={() => void groupApplication.refetch()}>{msg("重试")}</Button></p>
              )}
              {p.qq.value && options.length > 0 && (
                <QQGroupAdmission
                  application={groupApplication.data?.group_openid === targetGroup ? groupApplication.data : undefined}
                  challenge={groupApply.data}
                  options={options}
                  selectedGroup={targetGroup}
                  onGroupChange={(id) => { groupApply.reset(); setSelectedGroup(id); }}
                  pending={groupApply.isPending}
                  statusReady={!targetGroup || groupApplication.isSuccess}
                  error={groupApply.variables === targetGroup ? groupApply.error : null}
                  onApply={() => groupApply.mutate(targetGroup)}
                />
              )}
            </>
          )
        )}
      </CardContent>
    </Card>
  );
}

function QQGroupAdmission({
  application,
  challenge,
  options,
  selectedGroup,
  onGroupChange,
  pending,
  statusReady,
  error,
  onApply,
}: {
  application: QQGroupApplication | null | undefined;
  challenge: QQGroupApplicationChallenge | undefined;
  options: QQGroupSetting[];
  selectedGroup: string;
  onGroupChange: (value: string) => void;
  pending: boolean;
  statusReady: boolean;
  error: Error | null;
  onApply: () => void;
}) {
  const active = application && ["pending", "waiting_membership", "approving", "approved", "bound"].includes(application.status);
  const requiresChoice = options.length > 1;
  const currentCode = application?.status === "pending" && challenge?.id === application.id && challenge.group_openid === application.group_openid ? challenge.code : "";
  const targetGroup = selectedGroup || (options.length === 1 ? options[0].group_openid : "");
  const joinURL = options.find((option) => option.group_openid === targetGroup)?.join_url;
  return (
    <div className="community-bot-bind">
      {requiresChoice && (
        <Select
          label={msg("申请加入 QQ 群")}
          value={selectedGroup}
          onValueChange={onGroupChange}
          options={options.map((option) => ({
            value: option.group_openid,
            label: option.label || option.group_openid,
          }))}
          placeholder={msg("请选择 QQ 群")}
          disabled={pending}
        />
      )}
      {!statusReady ? null : currentCode ? (
        <>
          <div className="grid min-w-0 basis-full gap-2">
            <p role="status">{msg("用填写的 QQ 申请入群，并将此码填入验证信息")}</p>
            <QQVerificationCode code={currentCode} />
          </div>
          {joinURL && validQQJoinURL(joinURL) && (
            <Button asChild variant="outline" size="sm" className="h-auto min-h-11 max-w-full whitespace-normal py-1.5">
              <a href={joinURL} target="_blank" rel="noopener noreferrer">
                {msg("打开 QQ 申请入群")}<ExternalLink aria-hidden="true" />
              </a>
            </Button>
          )}
        </>
      ) : application?.status === "bound" ? (
        <p role="status">{msg("已入群，QQ 已绑定")}</p>
      ) : application?.status === "waiting_membership" ? (
        <p role="status">{msg("已收到入群申请，加入军团并同步后自动通过")}</p>
      ) : active ? (
        <p role="status">
          {application.status === "approved" ? msg("入群申请已通过，等待入群确认") : msg("入群申请处理中")}
        </p>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-auto min-h-11 max-w-full whitespace-normal py-1.5"
          disabled={pending || !targetGroup}
          onClick={onApply}
        >
          {pending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
          {msg("生成入群绑定码")}
        </Button>
      )}
      {error && <p className="login-error">{error.message}</p>}
    </div>
  );
}
function BindingSummary({
  label,
  binding,
  icon,
}: {
  label: string;
  binding: Binding;
  icon: "qq" | "nickname";
}) {
  const isNickname = icon === "nickname";
  const Icon = isNickname ? AtSign : MessageCircle;
  const confirmed = isNickname || binding.confirmation === "confirmed";
  return (
    <div className="community-binding">
      <span className="community-platform-icon">
        <Icon aria-hidden="true" />
      </span>
      <div className="community-binding-text">
        <h3>{label}</h3>
        <p>{binding.value || msg("未填写")}</p>
        <span
          className={`community-confirmation ${confirmed ? "is-confirmed" : ""}`}
          title={`${label} ${isNickname ? (binding.value ? msg("已填写") : msg("资料未填写")) : confirmed ? msg("已确认") : binding.confirmation === "unfilled" ? msg("资料未填写") : msg("待确认")}`}
        >
          {isNickname
            ? binding.value
              ? msg("已填写")
              : msg("未填写")
            : confirmed
            ? msg("已确认")
            : binding.confirmation === "unfilled"
              ? msg("未填写")
              : msg("待确认")}
        </span>
      </div>
    </div>
  );
}
function ProfileEditor({
  profile,
  csrf,
  onCancel,
  onSaved,
  onReload,
}: {
  profile: Profile;
  csrf: string;
  onCancel?: () => void;
  onSaved: (p: Profile) => Promise<void>;
  onReload: () => Promise<void>;
}) {
  const [qq, setQQ] = useState(profile.qq.value);
  const [kook, setKOOK] = useState(profile.kook.value);
  // Retain the revision with the draft, even if a background refetch changes props.
  const [version] = useState(profile.version);
  const [errors, setErrors] = useState({ qq: "", kook: "" });
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState("");
  const qqRef = useRef<HTMLInputElement>(null);
  const kookRef = useRef<HTMLInputElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const save = useMutation({
    mutationFn: () =>
      saveProfile(
        { qq_number: qq.trim(), kook_name: kook.trim(), version },
        csrf,
      ),
    onSuccess: onSaved,
  });
  useEffect(() => {
    if (save.error || reloadError) summary.current?.focus();
  }, [save.error, reloadError]);
  const pending = save.isPending || reloading;
  const changedConfirmed =
    (qq.trim() !== profile.qq.value &&
      profile.qq.confirmation === "confirmed");
  return (
    <form
      className="community-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const next = validateDetails(qq, kook);
        setErrors(next);
        if (next.qq) {
          qqRef.current?.focus();
          return;
        }
        if (next.kook) {
          kookRef.current?.focus();
          return;
        }
        save.mutate();
      }}
    >
      <div className="community-form-fields">
        <div className="community-field">
          <label htmlFor="community-qq">
            <MessageCircle size={16} aria-hidden="true" />
            {msg("QQ 号")}{" "}
          </label>
          <FormInput
            ref={qqRef}
            id="community-qq"
            name="qq_number"
            inputMode="numeric"
            autoComplete="off"
            required
            maxLength={12}
            value={qq}
            disabled={pending}
            aria-invalid={!!errors.qq}
            aria-describedby={errors.qq ? "community-qq-error" : undefined}
            onChange={(e) => {
              const value = e.target.value;
              setQQ(value);
              setErrors((x) => ({
                ...x,
                qq: x.qq ? validateDetails(value, kook).qq : "",
              }));
            }}
            onBlur={() =>
              setErrors((x) => ({ ...x, qq: validateDetails(qq, kook).qq }))
            }
          />
          {errors.qq && (
            <p id="community-qq-error" className="login-error">
              {errors.qq}
            </p>
          )}
        </div>
        <div className="community-field">
          <label htmlFor="community-kook">
            <AtSign size={16} aria-hidden="true" />
            {msg("昵称")}{" "}
          </label>
          <FormInput
            ref={kookRef}
            id="community-kook"
            name="kook_name"
            autoComplete="off"
            required
            maxLength={128}
            value={kook}
            disabled={pending}
            aria-invalid={!!errors.kook}
            aria-describedby={errors.kook ? "community-kook-error" : undefined}
            onChange={(e) => {
              const value = e.target.value;
              setKOOK(value);
              setErrors((x) => ({
                ...x,
                kook: x.kook ? validateDetails(qq, value).kook : "",
              }));
            }}
            onBlur={() =>
              setErrors((x) => ({ ...x, kook: validateDetails(qq, kook).kook }))
            }
          />
          {errors.kook && (
            <p id="community-kook-error" className="login-error">
              {errors.kook}
            </p>
          )}
        </div>
      </div>
      {changedConfirmed && (
        <p className="community-warning">
          {msg("修改后，对应平台需要重新确认。")}
        </p>
      )}
      {(save.error || reloadError) && (
        <div
          ref={summary}
          role="alert"
          tabIndex={-1}
          className="community-form-error"
        >
          <p>{reloadError || save.error?.message}</p>
          {save.error instanceof APIError && save.error.status === 409 && (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={async () => {
                setReloading(true);
                try {
                  await onReload();
                } catch {
                  setReloadError(msg("读取失败，请重试"));
                } finally {
                  setReloading(false);
                }
              }}
            >
              {msg("读取最新资料")}{" "}
            </Button>
          )}
        </div>
      )}
      <div className="community-form-actions">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onCancel}
          >
            {msg("取消")}{" "}
          </Button>
        )}
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {save.isPending && (
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          )}
          {save.isPending ? msg("正在保存") : msg("保存资料")}
        </Button>
      </div>
    </form>
  );
}

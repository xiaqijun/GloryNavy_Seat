import { PageTitle } from "@/app/page-title";
import { SearchInput } from "@/components/search-input";
import { normalizeSearch, useSearchDraft } from "@/lib/use-search-draft";
import { msg } from "@/lib/i18n";
import { getModuleCatalog } from "@/app/catalog";
import { Clock3, Orbit } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Crown,
  FileText,
  RefreshCw,
  Search,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { IconAction } from "@/components/ui/icon-action";
import { Button } from "@/components/ui/button";
import { EveImage } from "@/components/eve-image";
import { useManagementAccess } from "./use-management-access";
import { getMembers } from "./manage-api";
import { getMemberData } from "./members-api";
import { roleLabel } from "./role-labels";
import {
  getCharacterSync,
  resourceLabel,
  syncLabel,
  syncDate,
  contractDetailLabel,
} from "@/modules/eve/sync-api";
import "./members.css";
import { CorporationCleanupButton } from "./corporation-cleanup";

function Feedback({
  error,
  text,
  retry,
}: {
  error?: Error | null;
  text?: string;
  retry?: () => void;
}) {
  return (
    <div className="member-feedback" role={error ? "alert" : "status"}>
      <UsersRound aria-hidden="true" size={26} />
      <p>{error?.message ?? text}</p>
      {retry && (
        <IconAction label={msg("重试读取成员")} onClick={retry}>
          <RefreshCw />
        </IconAction>
      )}
    </div>
  );
}
export default function MembersPage() {
  const { session, access } = useManagementAccess();
  if (session.isSuccess && !session.data.session)
    return <Navigate to="/" replace />;
  if (session.isError || access.isError)
    return (
      <Feedback
        error={session.error ?? access.error}
        retry={() => {
          void session.refetch();
          void access.refetch();
        }}
      />
    );
  if (!access.isSuccess) return <Feedback text={msg("正在读取权限")} />;
  if (!access.data.administrator)
    return <Feedback text={msg("仅站点管理员可查看成员数据")} />;
  return <MembersWorkspace actor={session.data!.session!.user_id} />;
}
function MembersWorkspace({ actor }: { actor: string }) {
  const [params, setParams] = useSearchParams();
  const member = params.get("member");
  const workspace = useRef<HTMLDivElement>(null);
  const [split, setSplit] = useState(false);
  useLayoutEffect(() => {
    const element = workspace.current;
    if (!element) return;
    const measure = () => setSplit(element.clientWidth >= 840);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const patch = (v: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, value] of Object.entries(v)) {
      if (value) next.set(k, value);
      else next.delete(k);
    }
    setParams(next);
  };
  return (
    <div className="members-page" ref={workspace}>
      <PageTitle>{member ? msg("成员资料") : msg("成员")}</PageTitle>
      {member && (
        <div className="page-heading member-heading">
          <IconAction
            label={msg("返回成员列表")}
            onClick={() => patch({ member: "", character: "" })}
          >
            <ArrowLeft />
          </IconAction>
        </div>
      )}
      <MemberDirectory actor={actor} params={params} patch={patch} split={split} />
    </div>
  );
}
function MemberDirectory({
  actor,
  params,
  patch,
  split,
}: {
  actor: string;
  params: URLSearchParams;
  patch: (v: Record<string, string>) => void;
  split: boolean;
}) {
  const member = params.get("member");
  const showDirectory = split || !member;
  const search = params.get("q") ?? "",
    after = params.get("after") ?? "";
  const [draft, setDraft] = useSearchDraft(search);
  const trail = (params.get("trail") ?? "").split(",").filter(Boolean);
  const query = useQuery({
    queryKey: ["access", "member-directory", actor, search, after],
    queryFn: ({ signal }) => getMembers(search, after, signal),
    enabled: showDirectory,
    refetchInterval: 30_000,
  });
  const preview = !member && split && query.isSuccess ? query.data.items[0] : undefined;
  const browse = (values: Record<string, string>) => patch({ ...values, member: "", character: "" });
  return (
    <div className="member-browser" data-split={split && !!(preview || member)}>
      {showDirectory && (
        <Card className="member-directory py-0">
          <form
            className="member-toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              const next = normalizeSearch(draft);
              setDraft(next);
              browse({ q: next, after: "", trail: "" });
            }}
          >
            <label className="sr-only" htmlFor="member-search">
              {msg("搜索成员")}{" "}
            </label>
            <SearchInput
              id="member-search"
              clearable={!!search}
              onClear={() => { setDraft(""); browse({ q: "", after: "", trail: "" }); }}
              placeholder={msg("角色名称或 ID")}
              maxLength={200}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <IconAction type="submit" label={msg("搜索成员")}>
              <Search />
            </IconAction>
            <IconAction
              label={msg("刷新成员列表")}
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw />
            </IconAction>
          </form>
          {query.isPending ? (
            <Feedback text={msg("正在读取成员")} />
          ) : query.isError ? (
            <Feedback error={query.error} retry={() => void query.refetch()} />
          ) : (
            <>
              <div className="member-list">
                {query.data.items.length === 0 ? (
                  <Feedback text={msg("没有匹配的成员")} />
                ) : (
                  query.data.items.map((m) => (
                    <button
                      className="member-list-row"
                      key={m.user_id}
                      aria-current={member === m.user_id || preview?.user_id === m.user_id ? "true" : undefined}
                      onClick={() => patch({ member: m.user_id, character: "" })}
                    >
                      <EveImage
                        kind="character"
                        id={m.character_id}
                        className="member-avatar"
                      />
                      <span className="member-copy">
                        <strong>{m.name}</strong>
                        <span>
                          {m.character_count} {msg("个角色")}{" "}
                          {m.administrator ? msg(" · 管理员") : ""}
                        </span>
                      </span>
                      <ArrowRight size={18} aria-hidden="true" />
                    </button>
                  ))
                )}
              </div>
            </>
          )}
          <div className="member-pager">
            {!member && (
              <div className="member-directory-settings">
                <CorporationCleanupButton actor={actor} />
              </div>
            )}
            {query.isSuccess && (
              <>
                <span>
                  {msg("第")} {trail.length + 1} {msg("页")}
                </span>
                <IconAction
                  label={msg("上一页成员")}
                  disabled={!after}
                  onClick={() => {
                    const prev = trail.slice(0, -1);
                    browse({
                      after: trail.at(-1) === "0" ? "" : (trail.at(-1) ?? ""),
                      trail: prev.join(","),
                    });
                  }}
                >
                  <ChevronLeft />
                </IconAction>
                <IconAction
                  label={msg("下一页成员")}
                  disabled={!query.data.next}
                  onClick={() =>
                    browse({
                      after: query.data.next,
                      trail: [...trail, after || "0"].join(","),
                    })
                  }
                >
                  <ChevronRight />
                </IconAction>
              </>
            )}
          </div>
        </Card>
      )}
      {member ? (
        <div className="member-inspector">
          <MemberDetails
            key={member}
            actor={actor}
            member={member}
            selected={params.get("character")}
            select={(id) => patch({ character: id })}
          />
        </div>
      ) : preview && (
        <section className="member-directory-preview" aria-label={msg("成员资料")}>
          <div className="member-preview-identity">
            <EveImage kind="character" id={preview.character_id} className="member-preview-avatar" />
            <div>
              <h2><span>{msg("主角色")}</span>{" "}{preview.name}</h2>
            </div>
          </div>
          <dl>
            <div><dt>{msg("角色 ID")}</dt><dd>{preview.character_id}</dd></div>
            <div><dt>{msg("已绑定角色")}</dt><dd>{preview.character_count}</dd></div>
            {preview.administrator && <div><dt>{msg("平台角色")}</dt><dd>{msg("管理员")}</dd></div>}
          </dl>
          <Button variant="outline" onClick={() => patch({ member: preview.user_id, character: "" })}>
            {msg("成员资料")} <ArrowRight size={16} aria-hidden="true" />
          </Button>
        </section>
      )}
    </div>
  );
}
export function MemberDetails({
  actor,
  member,
  selected,
  select,
  focusHeading = true,
}: {
  actor: string;
  member: string;
  selected: string | null;
  select: (id: string) => void;
  focusHeading?: boolean;
}) {
  const catalog = useQuery({
    queryKey: ["host", "modules"],
    queryFn: ({ signal }) => getModuleCatalog(signal),
  });
  const query = useQuery({
    queryKey: ["access", "member-data", actor, member],
    queryFn: ({ signal }) => getMemberData(member, signal),
    refetchInterval: 30_000,
  });
  const heading = useRef<HTMLHeadingElement>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading, query.isSuccess]);
  if (query.isPending) return <Feedback text={msg("正在读取成员资料")} />;
  if (query.isError)
    return <Feedback error={query.error} retry={() => void query.refetch()} />;
  const data = query.data;
  const ch = selected
    ? data.characters.find((c) => c.id === selected)
    : (data.characters.find((c) => c.is_main) ?? data.characters[0]);
  const fact = data.access.characters.find((f) => f.character_id === ch?.id);
  const fresh =
    !!fact &&
    ["ready", "retry"].includes(fact.state) &&
    Date.parse(fact.valid_until) > now;
  return (
    <>
      <div
        className="member-characters"
        role="group"
        aria-label={msg("成员角色")}
      >
        {data.characters.map((c) => (
          <button
            key={c.id}
            aria-pressed={c.id === ch?.id}
            onClick={() => select(c.id)}
          >
            <EveImage
              kind="character"
              id={c.id}
              className="member-small-avatar"
            />
            <span className="member-character-name">{c.name}</span>
            {c.is_main && <Crown size={15} aria-label={msg("主角色")} />}
            {c.id === ch?.id && <Check size={16} aria-hidden="true" />}
          </button>
        ))}
      </div>
      {!ch ? (
        <Feedback text={msg("该角色已不可用")} />
      ) : (
        <div className="member-detail-grid">
          <Card className="member-profile py-0">
            <div className="member-identity">
              <EveImage
                kind="character"
                id={ch.id}
                className="member-large-avatar"
              />
              <div className="member-copy">
                <h2 ref={heading} tabIndex={-1}>
                  {ch.name}
                </h2>
                <span>
                  #{ch.id}
                  {ch.status === "blocked" ? msg(" · 身份异常") : ""}
                </span>
              </div>
              <IconAction
                label={msg("刷新成员资料")}
                disabled={query.isFetching}
                onClick={() => void query.refetch()}
              >
                <RefreshCw />
              </IconAction>
            </div>
            <div className="member-corporation">
              <EveImage
                kind="corporation"
                id={fact?.corporation.id ?? "0"}
                className="member-avatar"
              />
              <div className="member-copy">
                <strong>
                  {fact?.corporation.name || msg("军团资料未同步")}
                </strong>
                <span>
                  {fact?.corporation.id && fact.corporation.id !== "0"
                    ? `#${fact.corporation.id}`
                    : msg("等待 EVE 授权与同步")}
                </span>
              </div>
              <span className={`member-badge ${fresh ? "is-ready" : ""}`}>
                {fresh
                  ? msg("已同步")
                  : fact?.state === "reauthorize"
                    ? msg("需授权")
                    : msg("待更新")}
              </span>
            </div>
            <div className="member-role-groups">
              {(
                [
                  [msg("职务"), fact?.roles],
                  [msg("总部"), fact?.roles_at_hq],
                  [msg("基地"), fact?.roles_at_base],
                  [msg("其他"), fact?.roles_at_other],
                ] as const
              )
                .filter(
                  ([label, roles]) => label === msg("职务") || !!roles?.length,
                )
                .map(([label, roles]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <div>
                      {roles?.length ? (
                        roles.map((role) => (
                          <span className="member-badge" key={role}>
                            {roleLabel(role)}
                          </span>
                        ))
                      ) : (
                        <span className="member-muted">{msg("未分配")}</span>
                      )}
                    </div>
                  </div>
                ))}
            </div>
            <div className="member-platform-roles">
              <ShieldCheck size={17} aria-hidden="true" />
              <span>{msg("平台角色")}</span>
              {data.access.administrator && (
                <span className="member-badge is-ready">{msg("管理员")}</span>
              )}
              {data.access.site_roles.map((r) => (
                <span className="member-badge" key={r.id}>
                  {r.name}
                </span>
              ))}
              {!data.access.administrator && !data.access.site_roles.length && (
                <span className="member-muted">{msg("未分配")}</span>
              )}
            </div>
            {ch.status === "active" && (
              <div className="member-data-links">
                <Link
                  className="member-link"
                  to={`/contracts?${new URLSearchParams({ member, kind: "character", owner: ch.id })}`}
                >
                  <FileText size={18} aria-hidden="true" />
                  {msg("查看合同")} <ArrowRight size={16} aria-hidden="true" />
                </Link>
                {catalog.data?.some((m) => m.id === "wallet") && (
                  <Link
                    className="member-link"
                    to={`/wallet?${new URLSearchParams({ member, owner: ch.id })}`}
                  >
                    {msg("查看钱包")}{" "}
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                )}
                {catalog.data?.some((m) => m.id === "skills") && (
                  <Link
                    className="member-link"
                    to={`/skills?${new URLSearchParams({ member, character: ch.id })}`}
                  >
                    {msg("技能管理")}{" "}
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                )}
                {catalog.data?.some((m) => m.id === "fittings") && (
                  <Link
                    className="member-link"
                    to={`/fittings?${new URLSearchParams({ member, character: ch.id })}`}
                  >
                    <Orbit size={18} aria-hidden="true" />
                    {msg("舰船配置")}{" "}
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                )}
                {catalog.data?.some((m) => m.id === "attendance") && (
                  <Link
                    className="member-link"
                    to={`/attendance?${new URLSearchParams({ view: "online", member })}`}
                  >
                    <Clock3 size={18} aria-hidden="true" />
                    {msg("在线时长")}{" "}
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                )}
              </div>
            )}
            {ch.status === "active" && (
              <MemberSync key={ch.id} actor={actor} character={ch.id} />
            )}
          </Card>
          <Card className="member-community py-0">
            <h2>{msg("社区资料")}</h2>
            {data.community ? (
              (
                [
                  ["QQ", data.community.qq],
                  [msg("昵称"), data.community.kook],
                ] as const
              ).map(([label, b]) => (
                <div key={label}>
                  <span className="member-muted">{label}</span>
                  <strong>{b.value || msg("未填写")}</strong>
                  <span
                    className={`member-badge ${label === msg("昵称") || b.confirmation === "confirmed" ? "is-ready" : ""}`}
                  >
                    {label === msg("昵称")
                      ? b.value
                        ? msg("已填写")
                        : msg("未填写")
                      : {
                          unfilled: msg("未填写"),
                          pending: msg("待确认"),
                          confirmed: msg("已确认"),
                        }[b.confirmation]}
                  </span>
                </div>
              ))
            ) : (
              <p className="member-muted">{msg("社区模块未启用")}</p>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
function MemberSync({
  actor,
  character,
}: {
  actor: string;
  character: string;
}) {
  const query = useQuery({
    queryKey: ["eve", "sync", "member-read", actor, character],
    queryFn: ({ signal }) => getCharacterSync(character, signal),
    refetchInterval: 30_000,
  });
  return (
    <section className="member-sync" aria-label={msg("角色同步状态")}>
      <h3>{msg("ESI 同步")}</h3>
      {query.isPending ? (
        <p className="member-muted" role="status">
          {msg("正在读取同步状态")}{" "}
        </p>
      ) : query.isError ? (
        <Feedback error={query.error} retry={() => void query.refetch()} />
      ) : query.data.targets.length === 0 ? (
        <p className="member-muted">{msg("暂无同步记录")}</p>
      ) : (
        query.data.targets.map((t) => (
          <div key={t.id}>
            <strong>{resourceLabel(t.resource)}</strong>
            <span className="member-badge">{syncLabel(t)}</span>
            <time dateTime={t.last_success_at ?? undefined}>
              {syncDate(t.last_success_at)}
            </time>
            {contractDetailLabel(t) && <small>{contractDetailLabel(t)}</small>}
          </div>
        ))
      )}
    </section>
  );
}

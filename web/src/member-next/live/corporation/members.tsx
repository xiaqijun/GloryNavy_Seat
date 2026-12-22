import { RecordGrid } from "@/components/ui/record-grid";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import { IconAction } from "@/components/ui/icon-action";
import { EveImage } from "@/components/eve-image";
import { SearchInput } from "@/components/search-input";
import { getMembers, type Member } from "@/modules/access/manage-api";
import { CorporationCleanupButton } from "@/modules/access/corporation-cleanup";
import { MemberDetails } from "@/modules/access/members-page";
import { msg } from "@/lib/i18n";
import { normalizeSearch, useSearchDraft } from "@/lib/use-search-draft";
import { Failure, Refresh } from "../shared";
import { StateBlock } from "../../ui";
import { Paging } from "../operations/common";
import { useBusinessParams } from "../operations/params";
import { useCompact } from "./hooks";
import { Split } from "./split";
import "./corporation.css";

export default function Members({ actor }: { actor: string }) {
  const { params, patch } = useBusinessParams();
  const search = params.get("q") || "",
    after = params.get("after") || "";
  const trail = (params.get("trail") || "").split(",").filter(Boolean);
  const [draft, setDraft] = useSearchDraft(search);
  const compact = useCompact();
  const q = useQuery({
    queryKey: ["access", "member-directory", actor, search, after],
    queryFn: ({ signal }) => getMembers(search, after, signal),
    refetchInterval: 30000,
    retry: false,
  });
  const rows = q.isSuccess ? q.data.items : [];
  const target = params.get("member") || "";
  const member = target || (!compact ? rows[0]?.user_id : "");
  const active = rows.find((r) => r.user_id === member);
  const searchFor = (value: string) => {
    const text = normalizeSearch(value);
    setDraft(text);
    patch({ q: text, member: "", character: "", after: "", trail: "" });
  };
  const turn = (after: string, history: string[]) =>
    patch({ after, trail: history.join(","), member: "", character: "" });
  const pick = (m: Member) => patch({ member: m.user_id, character: "" });
  const close = () => patch({ member: "", character: "" }, true);
  const next = q.isSuccess ? q.data.next : "";
  const identity = (m: Member) => (
    <>
      <EveImage kind="character" id={m.character_id} />
      <span>
        <b>{m.name || "#" + m.character_id}</b>
        {m.name && <small>#{m.character_id}</small>}
      </span>
    </>
  );
  const roles = (m: Member) =>
    [
      ...(m.administrator ? [msg("管理员")] : []),
      ...m.roles.map((r) => r.name),
    ].join(" · ");
  const people = (
    <div className="mn-table co-directory">
      <div className="co-list-scroll">
        <RecordGrid
          label={msg("成员")}
          rows={rows}
          rowKey={(m) => m.user_id}
          rowClassName={(m) => (m.user_id === member ? "co-selected" : "")}
          minWidth={540}
          columns={[
            {
              id: "name",
              label: msg("成员"),
              cell: (m) => (
                <button
                  type="button"
                  data-grid-action="open"
                  data-split-row={m.user_id}
                  aria-pressed={m.user_id === member}
                  onClick={() => pick(m)}
                >
                  {identity(m)}
                </button>
              ),
            },
            {
              id: "character",
              label: msg("角色 ID"),
              cell: (m) => "#" + m.character_id,
            },
            {
              id: "count",
              label: msg("绑定角色"),
              cell: (m) => m.character_count,
            },
            {
              id: "roles",
              label: msg("平台角色"),
              cell: (m) => roles(m) || "—",
            },
            {
              id: "open",
              label: <span className="sr-only">{msg("查看")}</span>,
              cell: (m) => (
                <IconAction
                  data-grid-action="more"
                  label={msg("查看 {0}", m.name || m.character_id)}
                  onClick={() => pick(m)}
                >
                  <ChevronRight />
                </IconAction>
              ),
            },
          ]}
          mobileRow={(m) => (
            <button
              type="button"
              className="co-person"
              data-grid-action="open"
              data-split-row={m.user_id}
              aria-pressed={m.user_id === member}
              onClick={() => pick(m)}
            >
              {identity(m)}
              <span>
                {msg("{0} 个角色", m.character_count)}
                {roles(m) && <small>{roles(m)}</small>}
              </span>
              <ChevronRight size={16} aria-hidden />
            </button>
          )}
        />
        {q.isError ? (
          <Failure error={q.error} retry={q.refetch} />
        ) : q.isPending ? (
          <StateBlock state="loading" title={msg("正在读取成员")} />
        ) : !rows.length ? (
          <StateBlock
            state="empty"
            title={msg("没有匹配的成员")}
            action={search || after ? msg("重置筛选") : undefined}
            onAction={() => searchFor("")}
          />
        ) : null}
      </div>
      <footer>
        <span>
          {msg("本页 {0} 人", rows.length)} ·{" "}
          {msg(
            "{0} 个角色",
            rows.reduce((n, r) => n + r.character_count, 0),
          )}
        </span>
        <Paging
          newer={
            after
              ? () =>
                  turn(
                    trail.at(-1) === "0" ? "" : trail.at(-1) || "",
                    trail.slice(0, -1),
                  )
              : undefined
          }
          older={
            next && next !== after && !trail.includes(next)
              ? () => turn(next, [...trail, after || "0"])
              : undefined
          }
        />
      </footer>
    </div>
  );
  const metrics = [
    [msg("本页成员"), rows.length],
    [msg("绑定角色"), rows.reduce((n, m) => n + m.character_count, 0)],
    [msg("管理员"), rows.filter((m) => m.administrator).length],
    [
      msg("未分配角色"),
      rows.filter((m) => !m.administrator && !m.roles.length).length,
    ],
  ] as const;
  return (
    <section className="co-root co-members" data-selected={!!target}>
      <div className="mn-card mt-strip" aria-label={msg("本页成员")}>
        {metrics.map(([title, count]) => (
          <div key={title}>
            <span>{title}</span>
            <b>{q.isSuccess ? count : "—"}</b>
          </div>
        ))}
      </div>
      <form
        className="co-bar"
        onSubmit={(e) => {
          e.preventDefault();
          searchFor(draft);
        }}
      >
        <SearchInput
          aria-label={msg("搜索成员")}
          clearable={!!search}
          maxLength={200}
          placeholder={msg("角色名称或 ID")}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onClear={() => searchFor("")}
        />
        <IconAction type="submit" label={msg("搜索成员")}>
          <Search />
        </IconAction>
        <Refresh pending={q.isFetching} onClick={() => void q.refetch()} />
        <CorporationCleanupButton actor={actor} />
      </form>
      <Split
        kind="members"
        selected={!!target}
        list={people}
        details={
          member ? (
            <aside
              className="co-profile"
              key={member}
              aria-label={msg("成员资料")}
            >
              <header>
                <IconAction label={msg("返回成员列表")} onClick={close}>
                  <ArrowLeft />
                </IconAction>
                <h2>{active?.name || msg("成员资料")}</h2>
              </header>
              {q.isError ? (
                <Failure error={q.error} retry={q.refetch} />
              ) : (
                <MemberDetails
                  actor={actor}
                  member={member}
                  focusHeading={compact}
                  selected={params.get("character")}
                  select={(id) => patch({ member, character: id })}
                />
              )}
            </aside>
          ) : null
        }
      />
    </section>
  );
}

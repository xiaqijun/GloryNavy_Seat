import { RecordGrid, type GridColumn } from "@/components/ui/record-grid";
import { SortButton } from "@/components/ui/sort-button";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  Search,
  ShieldCheck,
  UserRound,
  UserRoundMinus,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { IconAction } from "@/components/ui/icon-action";
import { EveImage } from "@/components/eve-image";
import { SearchInput } from "@/components/search-input";
import { getMembers, type Member } from "@/modules/access/manage-api";
import { CorporationCleanupButton } from "@/modules/access/corporation-cleanup";
import { MemberDetails } from "@/modules/access/members-page";
import { getLocale, msg } from "@/lib/i18n";
import { normalizeSearch, useSearchDraft } from "@/lib/use-search-draft";
import { Failure, Refresh } from "../shared";
import { Segments, StateBlock, Status } from "../../ui";
import { Paging } from "../operations/common";
import { useBusinessParams } from "../operations/params";
import { useCompact } from "./hooks";
import { Split } from "./split";
import { useDirectoryStats } from "./directory-stats";
import "./corporation.css";
import "./members.css";

function Presence({ value }: { value: boolean | undefined }) {
  if (value === undefined) return <>—</>;
  return (
    <Status tone={value ? "mint" : "plain"}>
      {value ? msg("在线") : msg("离线")}
    </Status>
  );
}

function Meter({ value, max }: { value: number; max: number }) {
  return (
    <span aria-hidden className="roster-track">
      <i style={{ width: `${(100 * value) / Math.max(max, 1)}%` }} />
    </span>
  );
}

function PapBands({ values }: { values: number[] }) {
  const counts = [0, 0, 0, 0];
  for (const value of values)
    counts[value >= 10 ? 0 : value >= 5 ? 1 : value >= 1 ? 2 : 3]++;
  return (
    <section className="roster-bands">
      <h3>{msg("本月军团 PAP 分布")}</h3>
      <dl>
        {[msg("10 及以上"), "5–9", "1–4", "0"].map((label, i) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <Meter value={counts[i]} max={values.length} />
              {msg("{0} 人", counts[i])}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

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
  const page = q.isSuccess ? q.data.items : [];
  const stats = useDirectoryStats(actor, page);
  const { names } = stats;
  // Reserve the real columns on page transitions, including online-only
  // searches. A new page must not briefly select an unfiltered account.
  const loadingStats = stats.fetching && !stats.online;
  const online =
    stats.online ?? (loadingStats ? new Map<string, boolean>() : null);
  const pap = stats.pap ?? (loadingStats ? new Map<string, number>() : null);
  const displayName = (m: Member) =>
    names.get(m.user_id) || m.name || "#" + m.character_id;
  const filters = [
    { id: "", label: msg("全部") },
    ...(online ? [{ id: "online", label: msg("在线") }] : []),
    { id: "multi", label: msg("多角色") },
    { id: "admin", label: msg("管理员") },
  ];
  const view = filters.find((f) => f.id === params.get("filter"))?.id || "";
  const sort = params.get("sort") || "";
  const descending = params.get("order") === "desc";
  // The existing endpoint is cursor-based. Only filter and order the loaded
  // page; linked characters must never be counted as additional accounts.
  const rows = page.filter((row) => {
    if (view === "multi") return row.character_count > 1;
    if (view === "online") return online?.get(row.user_id);
    if (view === "admin") return row.administrator;
    return true;
  });
  if (sort) {
    const sign = descending ? -1 : 1;
    rows.sort((a, b) => {
      if (sort === "name")
        return (
          sign *
          displayName(a).localeCompare(displayName(b), getLocale(), {
            numeric: true,
          })
        );
      if (sort === "count")
        return sign * (a.character_count - b.character_count);
      if (sort !== "pap") return 0;
      const x = pap?.get(a.user_id),
        y = pap?.get(b.user_id);
      if (x === undefined || y === undefined)
        return Number(x === undefined) - Number(y === undefined);
      return sign * (x - y);
    });
  }
  const counts = rows.flatMap((m) => pap?.get(m.user_id) ?? []);
  const current = rows.flatMap((m) => online?.get(m.user_id) ?? []);
  const maximum = Math.max(1, ...counts);
  const characters = rows.reduce((n, r) => n + r.character_count, 0);
  const adminCount = rows.filter((m) => m.administrator).length;
  const unassigned = rows.filter(
    (m) => !m.administrator && !m.roles.length,
  ).length;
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
        <b>{displayName(m)}</b>
        {m.name && (
          <small>
            {displayName(m) !== m.name && m.name + " · "}#{m.character_id}
          </small>
        )}
      </span>
    </>
  );
  const roles = (m: Member) =>
    [
      ...(m.administrator ? [msg("管理员")] : []),
      ...m.roles.map((r) => r.name),
    ].join(" · ");
  const direction = (id: string) =>
    sort !== id ? undefined : descending ? "descending" : "ascending";
  const header = (column: string, label: string, small = false) => (
    <SortButton
      column={column}
      label={label}
      compact={small}
      order={direction(column)}
      className="mn-sort"
      onClick={() =>
        patch({
          sort: column,
          order: (column === sort ? !descending : column !== "name")
            ? "desc"
            : "asc",
        })
      }
    />
  );
  const activity: GridColumn<Member>[] = [];
  if (pap)
    activity.push({
      id: "pap",
      label: header("pap", msg("本月军团 PAP")),
      sort: direction("pap"),
      className: "roster-pap",
      cell: (row) => {
        const value = pap.get(row.user_id);
        return value === undefined ? (
          "—"
        ) : (
          <span className="roster-value">
            <Meter value={value} max={maximum} />
            <b>{value}</b>
          </span>
        );
      },
    });
  if (online)
    activity.push({
      id: "online",
      label: msg("在线状态"),
      className: "roster-online",
      cell: (row) => <Presence value={online.get(row.user_id)} />,
    });
  const people = (
    <div className="mn-table co-directory" data-activity={activity.length}>
      <div
        className="co-list-scroll"
        onClick={(e) => {
          if (
            !(e.target instanceof Element) ||
            e.target.closest("button, a") ||
            window.getSelection()?.toString()
          )
            return;
          const key = e.target.closest("tr")?.dataset.rowKey;
          const row = key && rows.find((m) => m.user_id === key);
          if (row) pick(row);
        }}
      >
        <RecordGrid
          label={msg("成员")}
          rows={rows}
          rowKey={(m) => m.user_id}
          rowClassName={(m) => (m.user_id === member ? "co-selected" : "")}
          minWidth={540 + activity.length * 92}
          columns={[
            {
              id: "name",
              label: header("name", msg("成员")),
              sort: direction("name"),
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
              label: msg("主角色"),
              cell: (m) => (
                <>
                  {m.name}
                  <small className="roster-id">#{m.character_id}</small>
                </>
              ),
            },
            {
              id: "roles",
              label: msg("平台角色"),
              cell: (m) => roles(m) || "—",
            },
            {
              id: "count",
              label: header("count", msg("角色数")),
              sort: direction("count"),
              className: "roster-count",
              cell: (m) => m.character_count,
            },
            ...activity,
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
          mobileHeader={
            <div className="mn-grid-sorts">
              {header("name", msg("成员"), true)}
              {header("count", msg("角色数"), true)}
              {pap && header("pap", msg("本月军团 PAP"), true)}
            </div>
          }
          mobileRow={(m) => (
            <button
              type="button"
              className="co-person"
              data-grid-action="open"
              data-split-row={m.user_id}
              aria-pressed={m.user_id === member}
              onClick={() => pick(m)}
            >
              <EveImage kind="character" id={m.character_id} />
              <span>
                <b>{displayName(m)}</b>
                {m.name && (
                  <small>
                    {displayName(m) !== m.name && m.name + " · "}#
                    {m.character_id}
                  </small>
                )}
                <small>
                  {[roles(m), msg("{0} 个角色", m.character_count)]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              <span>
                {online && <Presence value={online.get(m.user_id)} />}
                {pap && <small>PAP {pap.get(m.user_id) ?? "—"}</small>}
              </span>
              <ChevronRight size={16} aria-hidden />
            </button>
          )}
        />
        {q.isError ? (
          <Failure error={q.error} retry={q.refetch} />
        ) : q.isPending || (loadingStats && view === "online") ? (
          <StateBlock state="loading" title={msg("正在读取成员")} />
        ) : !rows.length ? (
          <StateBlock
            state="empty"
            title={msg("没有匹配的成员")}
            action={search || after || view ? msg("重置筛选") : undefined}
            onAction={() => {
              setDraft("");
              patch({
                q: "",
                member: "",
                character: "",
                after: "",
                trail: "",
                filter: "",
              });
            }}
          />
        ) : null}
      </div>
      <footer>
        <span aria-live="polite">
          {q.isSuccess &&
            [
              msg("本页 {0} 人", rows.length),
              msg("{0} 个角色", characters),
              ...(online ? [msg("管理员") + " " + adminCount] : []),
              ...(pap ? [msg("未分配角色") + " " + unassigned] : []),
            ].join(" · ")}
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
  const metrics: [string, string | number, LucideIcon][] = [
    [msg("本页成员"), rows.length, UsersRound],
    online
      ? [
          msg("当前在线"),
          current.length ? current.filter(Boolean).length : "—",
          Activity,
        ]
      : [msg("管理员"), adminCount, ShieldCheck],
    [msg("绑定角色"), characters, UserRound],
    pap
      ? [
          msg("本月军团 PAP"),
          counts.length ? counts.reduce((a, b) => a + b, 0) : "—",
          CalendarDays,
        ]
      : [msg("未分配角色"), unassigned, UserRoundMinus],
  ];
  return (
    <section className="co-root co-members" data-selected={!!target}>
      <div className="mn-card mt-strip" aria-label={msg("本页成员")}>
        {metrics.map(([title, count, Icon]) => (
          <div key={title}>
            <span>
              <Icon size={16} aria-hidden />
              {title}
            </span>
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
        <Segments
          label={msg("本页筛选")}
          items={filters}
          value={view}
          onChange={(filter) => patch({ filter, member: "", character: "" })}
        />
        <div className="roster-find">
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
          <Refresh
            pending={q.isFetching || stats.fetching}
            onClick={() => {
              void q.refetch();
              stats.refresh();
            }}
          />
        </div>
        <CorporationCleanupButton actor={actor} />
      </form>
      <Split
        kind="members"
        selected={!!target}
        list={people}
        details={
          member ? (
            <div className="roster-aside">
              <aside
                className="co-profile"
                key={member}
                aria-label={msg("成员资料")}
              >
                <header>
                  <IconAction label={msg("返回成员列表")} onClick={close}>
                    <ArrowLeft />
                  </IconAction>
                  <h2>{msg("成员资料")}</h2>
                </header>
                {active && (
                  <>
                    <div className="roster-identity">
                      <EveImage kind="character" id={active.character_id} />
                      <div>
                        <h2>{displayName(active)}</h2>
                        <small>
                          {[
                            active.name && "#" + active.character_id,
                            roles(active),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </div>
                      {online && (
                        <Presence value={online.get(active.user_id)} />
                      )}
                    </div>
                    {pap && (
                      <dl className="roster-summary">
                        <div>
                          <dt>{msg("主角色")}</dt>
                          <dd>{active.name || "#" + active.character_id}</dd>
                        </div>
                        <div>
                          <dt>{msg("本月军团 PAP")}</dt>
                          <dd>{pap.get(active.user_id) ?? "—"}</dd>
                        </div>
                      </dl>
                    )}
                    <h3 className="roster-caption">
                      {msg("绑定角色")} <small>{active.character_count}</small>
                    </h3>
                  </>
                )}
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
              {counts.length > 1 && <PapBands values={counts} />}
            </div>
          ) : null
        }
      />
    </section>
  );
}

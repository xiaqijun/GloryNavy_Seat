import { useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { History, RefreshCw, Search } from "lucide-react";
import { msg } from "@/lib/i18n";
import { IconAction } from "@/components/ui/icon-action";
import { useToast } from "@/components/ui/toast-context";
import { RatePanel } from "@/modules/eve/rate-panel";
import { TokenPanel } from "@/modules/eve/token-panel";
import {
  getSyncRuns,
  getSyncTargets,
  refreshSync,
  resourceLabel,
  contractDetailLabel,
  reasonLabel,
  syncDate,
  syncLabel,
  type SyncTarget,
} from "@/modules/eve/sync-api";
import "@/modules/eve/sync.css";
import { mayRetry } from "./rules";
import {
  Facts,
  DetailDrawer,
  Status,
  Segments,
  Select,
  StateBlock,
  Button,
  SearchBox,
} from "../../ui";
import { useBusinessParams } from "../operations/params";
import { Paging } from "../operations/common";
import { Failure, Loading, Refresh } from "../shared";

const states = [
  ["", msg("全部状态")],
  ["failed", msg("同步失败")],
  ["blocked", msg("需要处理")],
  ["deferred", msg("稍后重试")],
  ["running", msg("同步中")],
  ["queued", msg("已排队")],
  ["idle", msg("等待下次同步")],
].map(([value, label]) => ({ value, label }));
const views = [
  { id: "tasks", label: msg("同步任务") },
  { id: "rate-limits", label: msg("令牌桶") },
  { id: "tokens", label: msg("登录令牌") },
];
type Props = { user: string; csrf: string };

export default function Sync(props: Props) {
  const { params, patch } = useBusinessParams();
  const view = views.find((v) => v.id === params.get("view"))?.id ?? "tasks";
  const state =
    states.find((s) => s.value === params.get("state"))?.value ?? "";
  const search = params.get("search")?.trim() || "";
  return (
    <div className="ma-page">
      <Segments
        label={msg("同步管理视图")}
        items={views}
        value={view}
        onChange={(v) => patch({ view: v === "tasks" ? "" : v })}
      />
      {view === "tasks" ? (
        <Tasks
          key={JSON.stringify([state, search])}
          {...props}
          state={state}
          search={search}
        />
      ) : (
        <div className="sync-page">
          <div className="sync-panel">
            {view === "tokens" ? (
              <TokenPanel user={props.user} />
            ) : (
              <RatePanel user={props.user} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
function Tasks({
  user,
  csrf,
  state,
  search,
}: Props & { state: string; search: string }) {
  const { patch } = useBusinessParams();
  const [term, edit] = useState(search),
    [history, inspect] = useState<SyncTarget | null>(null);
  const [pages, turn] = useState([""]);
  const after = pages.at(-1) ?? "";
  const toast = useToast();
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ["eve", "sync", "management", user, search, state, after],
    queryFn: ({ signal }) => getSyncTargets(search, state, after, signal),
    refetchInterval: (q) =>
      q.state.data?.targets.some((t) => ["running", "queued"].includes(t.state))
        ? 5000
        : 30000,
    refetchIntervalInBackground: false,
  });
  const retry = useMutation({
    mutationFn: (id: string) => refreshSync(id, csrf, undefined, true),
    onSuccess: async (rows) => {
      toast.info(
        rows.some((r) => r.outcome === "deferred")
          ? msg("已安排，将在可更新时重试")
          : msg("已加入同步队列"),
      );
      await client.invalidateQueries({ queryKey: ["eve", "sync"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const next = list.data?.next_cursor;
  const current =
    list.data?.targets.find((t) => t.id === history?.id) ?? history;
  const tasks = list.data?.targets;
  const counts = [
    [msg("本页任务"), tasks?.length],
    [
      msg("需要处理"),
      tasks?.filter((t) => t.state === "blocked" || t.state === "failed")
        .length,
    ],
    [msg("同步中"), tasks?.filter((t) => t.state === "running").length],
    [msg("已排队"), tasks?.filter((t) => t.state === "queued").length],
  ] as const;
  return (
    <>
      <div className="mn-card mt-strip mt-sync">
        {counts.map(([title, count]) => (
          <div key={title}>
            <span>{title}</span>
            <b>{count ?? "—"}</b>
          </div>
        ))}
      </div>
      <div className="ma-row">
        <form
          className="ma-actions"
          onSubmit={(e) => {
            e.preventDefault();
            turn([""]);
            patch({ search: term.trim() });
          }}
        >
          <SearchBox
            label={msg("角色名或 ID")}
            value={term}
            onChange={(s) => {
              edit(s);
              if (!s && search) patch({ search: "" });
            }}
          />
          <Button type="submit">
            <Search size={16} />
            {msg("搜索")}
          </Button>
          <Select
            label={msg("同步状态")}
            value={state || "all"}
            onValueChange={(v) =>
              patch({ search: term.trim(), state: v === "all" ? "" : v })
            }
            options={states.map((s) => ({ ...s, value: s.value || "all" }))}
          />
        </form>
        <Refresh
          pending={list.isFetching}
          onClick={() => void list.refetch()}
        />
      </div>
      <section className="mn-card ma-list" aria-label={msg("同步任务")}>
        {list.isError ? (
          <Failure error={list.error} retry={() => void list.refetch()} />
        ) : list.isPending ? (
          <Loading />
        ) : (
          <>
            {!list.data.available && (
              <p role="alert">{msg("同步服务暂不可用")}</p>
            )}
            {!list.data.targets.length ? (
              <StateBlock
                state="empty"
                title={msg("暂无匹配的同步任务")}
                action={search || state ? msg("重置筛选") : undefined}
                onAction={() => patch({ search: "", state: "" })}
              />
            ) : (
              <table className="ma-table">
                <thead>
                  <tr>
                    {[
                      msg("角色"),
                      msg("数据项"),
                      msg("状态"),
                      msg("最近成功"),
                      msg("下次执行"),
                      msg("操作"),
                    ].map((title) => (
                      <th key={title}>{title}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {list.data.targets.map((t) => {
                    const item = resourceLabel(t.resource),
                      name = t.name || t.character_id;
                    const show = () => inspect(t);
                    const text = syncLabel(t);
                    return (
                      <tr key={t.id}>
                        <td>
                          <button className="mn-link" onClick={show}>
                            {name}
                          </button>
                          <small>{t.character_id}</small>
                        </td>
                        <td>
                          {item}
                          {contractDetailLabel(t) && (
                            <small>{contractDetailLabel(t)}</small>
                          )}
                        </td>
                        <td>
                          <button
                            aria-label={msg("按状态筛选") + " · " + text}
                            onClick={() =>
                              patch({
                                search: term.trim(),
                                state: t.state === state ? "" : t.state,
                              })
                            }
                          >
                            <Status
                              tone={
                                t.state === "failed"
                                  ? "rose"
                                  : t.state === "blocked" || t.failed_details
                                    ? "gold"
                                    : t.state === "idle" &&
                                        t.freshness === "fresh"
                                      ? "mint"
                                      : "plain"
                              }
                            >
                              {text}
                            </Status>
                          </button>
                          {t.reason && <small>{reasonLabel(t.reason)}</small>}
                        </td>
                        <td data-label={msg("最近成功")}>
                          {syncDate(t.last_success_at)}
                        </td>
                        <td data-label={msg("下次执行")}>
                          {t.state === "blocked"
                            ? msg("等待处理")
                            : syncDate(t.next_due_at)}
                        </td>
                        <td>
                          <div className="ma-actions">
                            <IconAction
                              label={
                                msg("{0}{1}运行记录", msg("查看"), item) +
                                " · " +
                                name
                              }
                              onClick={show}
                            >
                              <History />
                            </IconAction>
                            <IconAction
                              label={msg("重试{0}的{1}", name, item)}
                              disabled={
                                !mayRetry(
                                  t.state,
                                  list.data.available,
                                  retry.isPending,
                                )
                              }
                              onClick={() => retry.mutate(t.id)}
                            >
                              <RefreshCw />
                            </IconAction>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </>
        )}
        <Paging
          newer={
            pages.length > 1 ? () => turn((p) => p.slice(0, -1)) : undefined
          }
          older={
            next && !list.isFetching && !list.isError
              ? () => turn((p) => [...p, next])
              : undefined
          }
        />
      </section>
      {current && (
        <Runs user={user} target={current} close={() => inspect(null)} />
      )}
    </>
  );
}
function Runs({
  user,
  target: t,
  close,
}: {
  user: string;
  target: SyncTarget;
  close: () => void;
}) {
  const runs = useQuery({
    queryKey: ["eve", "sync", "runs", user, t.id],
    queryFn: ({ signal }) => getSyncRuns(t.id, signal),
  });
  return (
    <DetailDrawer title={msg("运行记录")} close={close}>
      <Facts
        items={[
          [msg("角色"), t.name || t.character_id],
          [msg("数据项"), resourceLabel(t.resource)],
          [msg("状态"), syncLabel(t)],
          [msg("最近成功"), syncDate(t.last_success_at)],
        ]}
      />
      {runs.isError ? (
        <Failure error={runs.error} retry={() => void runs.refetch()} />
      ) : runs.isPending ? (
        <Loading />
      ) : runs.data.runs.length ? (
        <ul className="ma-runs">
          {runs.data.runs.map((r) => (
            <li key={r.id}>
              <time dateTime={r.started_at}>{syncDate(r.started_at)}</time>
              <span>
                {r.outcome === "success"
                  ? msg("成功")
                  : r.outcome === "running"
                    ? msg("运行中")
                    : reasonLabel(r.reason) || msg("失败")}
              </span>
              <small>{r.http_status > 0 ? "HTTP " + r.http_status : "—"}</small>
            </li>
          ))}
        </ul>
      ) : (
        <StateBlock state="empty" title={msg("暂无运行记录")} />
      )}
    </DetailDrawer>
  );
}

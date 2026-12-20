import { useQueries, useQuery } from "@tanstack/react-query";
import { taskPath } from "./rules";
import { Link } from "react-router-dom";
import { ArrowUpRight, Database, Globe2, Server } from "lucide-react";
import { getLocale, msg } from "@/lib/i18n";
import { getSystemStatus } from "@/modules/system/api";
import {
  getSyncTargets,
  resourceLabel,
  reasonLabel,
  syncLabel,
} from "@/modules/eve/sync-api";
import { Panel, Status } from "../../ui";
import { Failure, Loading, Refresh } from "../shared";
import type { MemberNavigation } from "../../navigation";

export default function System({
  user,
  nav,
}: {
  user: string;
  nav: MemberNavigation;
}) {
  const health = useQuery({
    queryKey: ["system", "status", user],
    queryFn: ({ signal }) => getSystemStatus(signal),
    refetchInterval: 60000,
  });
  const sync = nav.byPath.has("/sync");
  const states = sync ? ["failed", "blocked"] : [];
  const flagged = useQueries({
    queries: states.map((state) => ({
      queryKey: ["eve", "sync", "management", user, "", state, ""],
      refetchInterval: 60000,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getSyncTargets("", state, "", signal),
    })),
  });
  const pending = health.isFetching || flagged.some((q) => q.isFetching);
  const refresh = () => {
    void health.refetch();
    for (const query of flagged) void query.refetch();
  };
  const tasks = flagged.flatMap((q) =>
    q.isSuccess ? q.data.targets.slice(0, 3) : [],
  );
  const services = nav.sections
    .flatMap((section) => section.items)
    .filter(
      (page) =>
        page.navigationGroup === "administration" && page.path !== "/system",
    );
  return (
    <div className="ma-page">
      <div className="ma-row">
        <h2>{msg("平台概览")}</h2>
        <div className="ma-actions">
          {health.dataUpdatedAt > 0 && (
            <small>
              {msg("上次成功检查")} ·{" "}
              {new Date(health.dataUpdatedAt).toLocaleString(getLocale(), {
                hour12: false,
              })}
            </small>
          )}
          <Refresh pending={pending} onClick={refresh} />
        </div>
      </div>
      {health.isError ? (
        <Failure error={health.error} retry={refresh} />
      ) : health.isPending ? (
        <Loading />
      ) : (
        <div className="ma-overview">
          {[
            {
              label: msg("平台服务"),
              icon: Server,
              value: msg("连接正常"),
              note: health.data.name,
            },
            {
              label: msg("数据库"),
              icon: Database,
              value: msg("已就绪"),
              note: "",
            },
            {
              label: msg("游戏环境"),
              icon: Globe2,
              value: "Tranquility",
              note: "",
            },
          ].map(({ label, icon: Icon, value, note }) => (
            <div key={label}>
              <span>
                <Icon size={17} />
                {label}
              </span>
              <strong>{value}</strong>
              {note && <small>{note}</small>}
            </div>
          ))}
        </div>
      )}
      <div className="ma-split">
        {sync && (
          <Panel
            title={msg("数据同步异常")}
            actions={
              <Link className="mn-link" to="/sync">
                {msg("同步任务")} ↗
              </Link>
            }
          >
            <div className="ma-actions ma-state-links">
              <Link to="/sync?state=failed">{msg("同步失败")}</Link>
              <Link to="/sync?state=blocked">{msg("需要处理")}</Link>
            </div>
            {flagged.some((q) => q.isPending) && <Loading />}
            {flagged.map((q, i) =>
              q.isError ? (
                <div key={states[i]}>
                  <b>
                    {states[i] === "failed" ? msg("同步失败") : msg("需要处理")}
                  </b>
                  <Failure error={q.error} retry={() => void q.refetch()} />
                </div>
              ) : null,
            )}
            {flagged.some((q) => q.isSuccess && !q.data.available) && (
              <p role="alert">{msg("同步服务暂不可用")}</p>
            )}
            {tasks.map((t) => (
              <Link className="ma-link" key={t.id} to={taskPath(t)}>
                <div>
                  <b>{t.name || t.character_id}</b>
                  <small>
                    {resourceLabel(t.resource)} ·{" "}
                    {reasonLabel(t.reason) || syncLabel(t)}
                  </small>
                </div>
                <Status tone={t.state === "failed" ? "rose" : "gold"}>
                  {syncLabel(t)}
                </Status>
                <ArrowUpRight size={16} />
              </Link>
            ))}
            {!tasks.length &&
              flagged.every((q) => q.isSuccess && q.data.available) && (
                <p className="ma-note">{msg("暂无失败或受阻的同步任务")}</p>
              )}
          </Panel>
        )}
        {health.isSuccess && (
          <Panel title={msg("平台服务")}>
            <div className="mt-inset">
              <span>{msg("服务版本")}</span>
              <b>{health.data.version}</b>
            </div>
            <div className="mt-inset">
              <span>{msg("数据结构版本")}</span>
              <b>v{health.data.schema_version}</b>
            </div>
            <div className="mt-inset">
              <span>{msg("上次成功检查")}</span>
              <b>
                {new Date(health.dataUpdatedAt).toLocaleString(getLocale())}
              </b>
            </div>
          </Panel>
        )}
      </div>
      {services.length > 0 && (
        <Panel title={msg("系统管理")}>
          <div className="mt-summary-links">
            {services.map(({ path, icon: Icon, label }) => (
              <Link className="ma-link" key={path} to={path}>
                {Icon && <Icon size={18} />}
                <b>{label}</b>
                <ArrowUpRight size={16} />
              </Link>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}

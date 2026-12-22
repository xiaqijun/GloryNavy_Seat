import { useState, useRef, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowLeft, Clock3, GraduationCap, ListChecks } from "lucide-react";
import { msg, getLocale } from "@/lib/i18n";
import { memberDetailsPath } from "@/lib/use-member-character";
import { AccountCharacterSelect } from "@/components/account-character-select";
import * as api from "@/modules/skills/api";
import { Queue, Plans, Meta, Levels } from "@/modules/skills/page";
import type { Session } from "@/modules/identity/api";
import { Status, Button, SearchBox, Select, StateBlock } from "../../ui";
import { DataTable } from "../../table";
import { moveFocus } from "../../keyboard";
import { useBusinessParams } from "../operations/params";
import { Failure, Loading, Refresh } from "../shared";
import { skillGroups, matchSkills } from "./rules";
import "./services.css";
const number = (value?: number | null) =>
  value == null ? "—" : value.toLocaleString(getLocale());
const states = {
  limited: msg("生效受限"),
  unknown: msg("生效未知"),
  effective: msg("正常生效"),
};
export default function Training({ session }: { session: Session }) {
  const { params, patch } = useBusinessParams();
  const member = params.get("member") || "",
    selected = params.get("character") || "";
  const plan = params.get("plan") || "",
    view = plan
      ? "plans"
      : params.get("view") === "queue"
        ? "queue"
        : params.get("view") === "plans"
          ? "plans"
          : "overview";
  const user = session.user_id;
  const qc = useQueryClient();
  const ctx = useQuery({
    queryKey: ["skills", "context", member],
    queryFn: ({ signal }) => api.context(member, signal),
    refetchInterval: 60000,
  });
  const profile = useQuery({
    queryKey: ["community", "profile", user],
    queryFn: ({ signal }) =>
      import("@/modules/community/api").then((m) => m.getProfile(signal)),
    enabled: !member,
    staleTime: 60000,
  });
  const chars = (ctx.isSuccess ? ctx.data.characters : []).map((c) => ({
    ...c,
    account_id: member || user,
    nickname: member
      ? undefined
      : profile.data?.kook.value?.trim() || undefined,
  }));
  const character = selected
    ? chars.find((c) => c.id === selected)
    : (chars.find((c) => !member && c.id === session.main_character?.id) ??
      chars[0]);
  const snapshot = useQuery({
    queryKey: ["skills", "snapshot", character?.id],
    queryFn: ({ signal }) => api.snapshot(character!.id, signal),
    enabled: !!character,
    refetchInterval: 60000,
  });
  const data = snapshot.isSuccess ? snapshot.data : undefined;
  if (ctx.isPending) return <Loading />;
  if (ctx.isError) return <Failure error={ctx.error} retry={ctx.refetch} />;
  const tabs = [
    ["overview", msg("技能总览"), GraduationCap],
    ["queue", msg("训练队列"), Clock3],
    ["plans", msg("军团要求"), ListChecks],
  ] as const;
  const corp = params.get("corporation") || character?.corporation_id || "";
  const corps = ctx.data.corporations.map((c) =>
    member ? { ...c, can_manage: false } : c,
  );
  return (
    <section className="sv-root sv-training">
      <header className="sv-bar">
        {member && (
          <Link
            className="mn-link"
            to={memberDetailsPath(member, character?.id)}
          >
            <ArrowLeft size={16} />
            {msg("成员资料")}
          </Link>
        )}
        <nav className="sv-tabs" aria-label={msg("技能视图")}>
          {tabs.map(([v, title, Icon]) => (
            <Button
              key={v}
              variant="ghost"
              aria-pressed={view === v}
              onClick={() => {
                if (view !== v) patch({ view: v, plan: "", corporation: "" });
              }}
            >
              <Icon size={16} />
              {title}
            </Button>
          ))}
        </nav>
        <div className="sv-tools">
          <AccountCharacterSelect
            label={msg("查看角色")}
            value={character?.id || ""}
            characters={character ? chars : []}
            disabled={!character}
            onChange={(character) =>
              patch({ character, plan: "", corporation: "", view })
            }
          />
          <Refresh
            pending={snapshot.isFetching || ctx.isFetching}
            onClick={() => void qc.invalidateQueries({ queryKey: ["skills"] })}
          />
        </div>
      </header>
      {!character ? (
        <StateBlock
          state="empty"
          title={selected ? msg("该角色已不可用") : msg("暂无可用角色")}
          action={selected ? msg("重置筛选") : undefined}
          onAction={() => patch({ character: "" })}
        />
      ) : (
        <>
          <div className="sv-metrics mn-card">
            <div>
              <b>{character.name}</b>
              {data && <Meta value={data.skills_meta} />}
            </div>
            <div>
              <span>{msg("技能点")}</span>
              <strong>{number(data?.total_sp)}</strong>
            </div>
            <div>
              <span>{msg("未分配")}</span>
              <strong>{number(data?.unallocated_sp)}</strong>
            </div>
            <div>
              <span>{msg("满级技能")}</span>
              <strong>
                {data?.skills_meta.observed_at
                  ? number(data.skills.filter((s) => s.trained === 5).length) +
                    " / " +
                    number(data.skills.length)
                  : "—"}
              </strong>
            </div>
            <Button
              variant="link"
              type="button"
              className="mn-link"
              onClick={() =>
                patch({ view: "queue", plan: "", corporation: "" })
              }
            >
              <Clock3 size={16} />
              {data?.queue.find((r) => r.state === "training")?.name ||
                msg("训练队列")}
            </Button>
          </div>
          {snapshot.isError && (
            <Failure error={snapshot.error} retry={snapshot.refetch} />
          )}
          {view === "plans" ? (
            <Plans
              key={[character.id, corp, plan, member].join(":")}
              corporations={corps}
              member={member}
              defaultCorp={corp}
              initialPlan={plan}
              csrf={session.csrf_token}
            />
          ) : snapshot.isPending ? (
            <Loading />
          ) : (
            data &&
            (view === "queue" ? (
              <Queue key={character.id} data={data} />
            ) : !data.skills_meta.observed_at ? (
              <StateBlock
                state="empty"
                title={
                  data.skills_meta.status === "blocked"
                    ? msg("请在我的角色页面重新授权")
                    : msg("技能正在等待同步")
                }
              />
            ) : (
              <Overview
                key={character.id}
                rows={data.skills}
                corp={corps.find((c) => c.id === corp)?.id}
                open={(id) =>
                  patch({
                    view: "plans",
                    plan: id,
                    corporation: corp,
                    character: character.id,
                  })
                }
              />
            ))
          )}
        </>
      )}
    </section>
  );
}

function Overview({
  rows,
  corp,
  open,
}: {
  rows: api.Skill[];
  corp?: string;
  open: (id: string) => void;
}) {
  const [query, filter] = useState(""),
    [state, switchState] = useState(""),
    [group, select] = useState("");
  const [index, turn] = useState(1);
  const [size, resize] = useState(12);
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const measure = () =>
      resize(
        window.innerWidth < 1100
          ? 15
          : Math.max(
              4,
              Math.floor(
                (el.clientHeight - 185) / (window.innerWidth >= 2450 ? 70 : 58),
              ),
            ),
      );
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);
  const catalog = useQuery({
    queryKey: ["skills", "catalog"],
    queryFn: ({ signal }) => api.catalog(signal),
    staleTime: 3600000,
  });
  const plans = useQuery({
    queryKey: ["skills", "plans", corp],
    queryFn: ({ signal }) => api.plans(corp!, signal),
    enabled: !!corp,
  });
  const english = new Map(catalog.data?.items.map((t) => [t.id, t.english]));
  const linked = new Map<string, api.Plan[]>();
  if (plans.isSuccess)
    for (const p of plans.data)
      for (const r of p.requirements) {
        const a = linked.get(r.skill_id) ?? [];
        a.push(p);
        linked.set(r.skill_id, a);
      }
  const groups = skillGroups(rows),
    total = groups.reduce((n, [, v]) => n + v, 0);
  const filtered = matchSkills(rows, english, group, state, query);
  const page = Math.max(1, Math.min(index, Math.ceil(filtered.length / size)));
  const reset = () => {
    filter("");
    select("");
    switchState("");
    turn(1);
  };
  const change = (v: string) => {
    select(v);
    turn(1);
  };
  const name = (r: api.Skill) => (
    <div className="sv-skill">
      <b>{r.name}</b>
      <small>
        {r.group}
        {r.queue_applied ? msg(" · 队列已完成") : ""}
      </small>
    </div>
  );
  const active = (r: api.Skill) =>
    r.active === null ? (
      <Status tone="plain">{states.unknown}</Status>
    ) : r.active < r.trained ? (
      <Status tone="gold">
        {states.limited} · {r.active}
      </Status>
    ) : (
      <span>{r.active}</span>
    );
  const matches = (r: api.Skill) =>
    linked.get(r.id)?.map((p) => (
      <Button
        variant="link"
        type="button"
        key={p.id}
        onClick={() => open(p.id)}
        className="mn-link"
      >
        {p.name}
      </Button>
    )) ?? "—";
  return (
    <div className="sv-overview" ref={area}>
      <aside
        className="mn-card sv-groups"
        onKeyDown={(event) => moveFocus(event, "button[aria-pressed]")}
      >
        <button type="button" aria-pressed={!group} onClick={() => change("")}>
          <b>{msg("已投入 SP")}</b>
          <b>{number(total)}</b>
        </button>
        {groups.map(([g, n]) => (
          <button
            type="button"
            key={g}
            aria-pressed={g === group}
            onClick={() => change(g === group ? "" : g)}
          >
            <span>{g}</span>
            <span>
              {number(n)} · {total ? ((100 * n) / total).toFixed(1) : 0}%
            </span>
            <progress value={n} max={total || 1} />
          </button>
        ))}
      </aside>
      <section className="sv-skill-table">
        <div className="sv-bar">
          <SearchBox
            label={msg("搜索技能")}
            value={query}
            onChange={(v) => {
              filter(v);
              turn(1);
            }}
          />
          <div className="sv-group-select">
            <Select
              label={msg("技能分类")}
              value={group}
              onValueChange={change}
              options={[
                { value: "", label: msg("全部分类") },
                ...groups.map(([g]) => ({ value: g, label: g })),
              ]}
            />
          </div>
          <Select
            label={msg("生效状态")}
            value={state}
            onValueChange={(v) => {
              switchState(v);
              turn(1);
            }}
            options={[
              { value: "", label: msg("全部状态") },
              ...Object.entries(states).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
          />
          {(catalog.isError || plans.isError) && (
            <Button
              variant="link"
              type="button"
              className="mn-link"
              onClick={() => {
                if (catalog.isError) void catalog.refetch();
                if (plans.isError) void plans.refetch();
              }}
            >
              {msg("技能目录或方案读取失败，重试")}
            </Button>
          )}
        </div>
        <DataTable
          label={msg("技能总览")}
          rowKey={(r) => r.id}
          rows={filtered.slice((page - 1) * size, page * size)}
          total={filtered.length}
          page={page}
          size={size}
          onPage={turn}
          status={
            filtered.length
              ? undefined
              : {
                  state: "empty",
                  title: msg("没有匹配的技能"),
                  action: msg("重置筛选"),
                  onAction: reset,
                }
          }
          columns={[
            { id: "name", label: msg("技能"), width: "29%", cell: name },
            {
              id: "trained",
              label: msg("已训练"),
              width: "17%",
              cell: (r) => <Levels value={r.trained} />,
            },
            {
              id: "active",
              label: msg("生效等级"),
              width: "17%",
              cell: active,
            },
            {
              id: "sp",
              label: msg("技能点"),
              align: "right",
              width: "17%",
              cell: (r) => number(r.points),
            },
            { id: "plan", label: msg("军团要求"), cell: matches },
          ]}
          mobileRow={(r) => (
            <div className="sv-skill-mobile">
              {name(r)}
              <span>{number(r.points)} SP</span>
              <Levels value={r.trained} />
              <span>
                {msg("生效等级")} · {active(r)}
              </span>
              {linked.has(r.id) && matches(r)}
            </div>
          )}
        />
      </section>
    </div>
  );
}

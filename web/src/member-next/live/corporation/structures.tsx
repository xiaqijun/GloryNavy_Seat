import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Fuel, ShieldCheck } from "lucide-react";
import { msg, getLocale } from "@/lib/i18n";
import { structures, type Structure } from "@/modules/structures/api";
import { EveImage } from "@/components/eve-image";
import {
  Button,
  Select,
  SearchBox,
  StateBlock,
  Status,
  type Tone,
} from "../../ui";
import { Failure, Loading, Refresh } from "../shared";
import { useBusinessParams } from "../operations/params";
import { contains } from "../operations/records";
import { buildingList, buildingName, buildingType, fuelLevel, fuelAlert } from "./data";
import { useMinute } from "./hooks";
import { beijingTime, fuelRemaining } from "./overview-data";
import { stateNames } from "./structure-states";
import "./corporation.css";
import "./structures.css";

const tones: Record<ReturnType<typeof fuelLevel>, Tone> = {
  normal: "mint",
  unknown: "plain",
  critical: "rose",
  expired: "rose",
  warning: "gold",
};
function chinaDate(at?: string) {
  return at && Number.isFinite(Date.parse(at))
    ? new Intl.DateTimeFormat(getLocale(), {
        timeZone: "Asia/Shanghai",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(at))
    : "—";
}
function typeName(s: Structure) {
  return (
    s.type_name?.trim() || (s.kind === "pos" ? msg("POS") : msg("Upwell 建筑"))
  );
}
function stateLabel(state: string) {
  return Object.hasOwn(stateNames, state)
    ? stateNames[state]
    : state || msg("未知");
}
function structureSystem(item: Structure) {
  return (
    item.solar_system_name ||
    (item.solar_system_id === "0" ? msg("未知星系") : item.solar_system_id)
  );
}
function StructureTime({ at }: { at?: string }) {
  const full = chinaDate(at);
  return full === "—" ? (
    <span>—</span>
  ) : (
    <time dateTime={at} title={full} aria-label={full}>
      {beijingTime(at)}
    </time>
  );
}
function Building({ item, now }: { item: Structure; now: number }) {
  const level = fuelLevel(item.fuel_expires, now);
  const remaining = fuelRemaining(item.fuel_expires, now);
  const warning =
    level === "critical"
      ? msg("24 小时内")
      : level === "warning"
        ? msg("72 小时内")
        : "";
  const reinforced = [
    "shield_reinforce",
    "armor_reinforce",
    "reinforced",
  ].includes(item.state);
  return (
    <article className="mn-card co-building">
      <header>
        <EveImage kind="type" id={item.type_id} variation="render" />
        <div>
          <h3>{buildingName(item)}</h3>
          <small>
            {structureSystem(item)} · {typeName(item)}
          </small>
        </div>
        <Status tone={reinforced ? "gold" : "plain"}>
          {stateLabel(item.state)}
        </Status>
      </header>
      <div className="co-fuel">
        <small>{msg("燃料到期")}</small>
        <StructureTime at={item.fuel_expires} />
      </div>
      {remaining && (
        <div aria-hidden="true" className="mt-fuel" data-level={level}>
          <i style={{ width: remaining.percent + "%" }} />
        </div>
      )}
      <div className="co-horizon co-remaining">
        <Status tone={tones[level]}>
          {!remaining
            ? msg("余量未知")
            : level === "expired"
              ? remaining.label
              : msg("剩余 {0}", remaining.label)}
        </Status>
        {warning && (
          <small>
            {msg("燃料告警")} · {warning}
          </small>
        )}
        {level === "expired" && <small>{msg("燃料告警")}</small>}
      </div>
      {item.unanchors_at && (
        <div className="co-horizon">
          <span>{msg("拆除时间")}</span>
          <StructureTime at={item.unanchors_at} />
        </div>
      )}
      {item.kind === "pos" && (
        <details>
          <summary>
            <Fuel size={16} />
            {msg("燃料仓")} <ChevronDown size={16} />
          </summary>
          {item.fuel?.length
            ? item.fuel.map((f) => (
                <div className="co-horizon" key={f.type_id}>
                  <span>{f.name || "#" + f.type_id}</span>
                  <b>× {f.quantity.toLocaleString(getLocale())}</b>
                </div>
              ))
            : msg("暂无燃料明细")}
        </details>
      )}
      {!!item.services?.length && (
        <details>
          <summary>
            <ShieldCheck size={16} />
            {msg("建筑服务")} · {item.services.length} <ChevronDown size={16} />
          </summary>
          {item.services.map((s) => (
            <div className="co-horizon" key={s.name}>
              <span>{s.name}</span>
              <span>{stateLabel(s.state)}</span>
            </div>
          ))}
        </details>
      )}
    </article>
  );
}
export default function Structures({ user }: { user: string }) {
  const { params, patch } = useBusinessParams();
  const corp = params.get("corporation_id") || params.get("corp") || "";
  const [keyword, search] = useState("");
  const type = params.get("type") || "";
  const alerts = params.get("alerts") === "1";
  const now = useMinute();
  const q = useQuery({
    queryKey: ["structures", "member", user],
    queryFn: ({ signal }) => structures("", signal),
    refetchInterval: 60000,
    retry: false,
  });
  if (q.isError) return <Failure error={q.error} retry={q.refetch} />;
  if (!q.data) return <Loading />;
  const items = q.data.items;
  const corps = new Map(
    items.map((i) => [i.corporation_id, i.corporation_name]),
  );
  const scoped = items.filter((i) => !corp || i.corporation_id === corp);
  const types = new Map<
    string,
    { value: string; name: string; count: number }
  >();
  for (const row of scoped) {
    const value = buildingType(row);
    const bucket = types.get(value) ?? { value, name: typeName(row), count: 0 };
    bucket.count++;
    types.set(value, bucket);
  }
  const candidates = buildingList(items, corp, type, "", alerts, now);
  const rows = keyword
    ? candidates.filter((s) =>
        contains(
          keyword,
          s.name,
          "#" + s.id,
          structureSystem(s),
          typeName(s),
          s.corporation_name,
          stateLabel(s.state),
          s.state,
        ),
      )
    : candidates;
  const alertCount = scoped.filter(
    (s) => fuelAlert(s, now) && (!type || buildingType(s) === type),
  ).length;
  const reset = () => {
    search("");
    patch({ corp: "", corporation_id: "", alerts: "", type: "" }, true);
  };
  const invalid = (!!corp && !corps.has(corp)) || (!!type && !types.has(type));
  const groups = new Map<string, Structure[]>();
  for (const item of rows) {
    const group = groups.get(item.corporation_id) ?? [];
    group.push(item);
    groups.set(item.corporation_id, group);
  }
  return (
    <div className="co-structures">
      <div className="co-structure-tools">
        {!invalid && (
          <div className="co-structure-filters">
            {corps.size > 1 && (
              <Select
                label={msg("军团")}
                value={corp}
                onValueChange={(id) =>
                  patch({ corporation_id: id, corp: "", type: "" })
                }
                options={[
                  { value: "", label: msg("全部军团") },
                  ...Array.from(corps, ([value, label]) => ({
                    value,
                    label: label || "#" + value,
                  })),
                ]}
              />
            )}
            <Select
              label={msg("建筑类型")}
              value={type}
              onValueChange={(id) => patch({ type: id })}
              options={[
                { value: "", label: msg("全部类型") + " · " + scoped.length },
                ...Array.from(types.values(), (v) => ({
                  value: v.value,
                  label: v.name + " · " + v.count,
                })),
              ]}
            />
            <Button
              variant="ghost"
              className="co-alert-toggle"
              aria-pressed={alerts}
              onClick={() => patch({ alerts: alerts ? "" : "1" })}
            >
              <span className="co-alert-check" aria-hidden="true">
                {alerts && <Check size={14} strokeWidth={3} />}
              </span>
              {msg("只看告警")} · {alertCount}
            </Button>
          </div>
        )}
        <div className="co-structure-search">
          <SearchBox
            label={msg("搜索建筑、星系或类型")}
            value={keyword}
            onChange={search}
          />
          <Refresh pending={q.isFetching} onClick={() => void q.refetch()} />
        </div>
      </div>
      {!items.length ? (
        <StateBlock state="empty" title={msg("暂无可查看的建筑")} />
      ) : !rows.length ? (
        <StateBlock
          state="empty"
          title={invalid ? msg("当前筛选已不可用") : msg("暂无符合条件的记录")}
          action={msg("重置筛选")}
          onAction={reset}
        />
      ) : (
        Array.from(groups, ([id, group]) => (
          <section key={id}>
            <header className="co-group">
              <h2>
                {corps.get(id) || "#" + id} · {group.length}
              </h2>
              <small>
                <StructureTime
                  at={
                    group.reduce((a, b) =>
                      Date.parse(a.observed_at) > Date.parse(b.observed_at)
                        ? a
                        : b,
                    ).observed_at
                  }
                />{" "}
                {msg("北京时间")}
              </small>
            </header>
            <div className="co-buildings">
              {group.map((item) => (
                <Building
                  key={item.kind + ":" + item.id}
                  item={item}
                  now={now}
                />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

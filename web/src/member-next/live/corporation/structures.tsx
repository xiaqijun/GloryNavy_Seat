import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronDown,
  Fuel,
  MapPin,
  ShieldCheck,
} from "lucide-react";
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
import { buildingList, buildingType, fuelLevel, fuelAlert } from "./data";
import { useMinute } from "./hooks";
import "./corporation.css";

const stateNames: Record<string, string> = {
  shield_vulnerable: msg("可攻击（护盾）"),
  armor_vulnerable: msg("可攻击（装甲）"),
  hull_vulnerable: msg("可攻击（结构）"),
  shield_reinforce: msg("护盾增强"),
  armor_reinforce: msg("装甲增强"),
  anchored: msg("已锚定"),
  anchoring: msg("锚定中"),
  unanchored: msg("未锚定"),
  unanchoring: msg("拆除中"),
  online: msg("在线"),
  offline: msg("离线"),
  onlining: msg("上线中"),
  reinforced: msg("增强中"),
  vulnerable: msg("可攻击"),
};
const tones: Record<ReturnType<typeof fuelLevel>, Tone> = {
  normal: "mint",
  unknown: "plain",
  critical: "rose",
  expired: "rose",
  warning: "gold",
};
const warnings = {
  normal: msg("正常"),
  unknown: msg("未知"),
  expired: msg("已过期"),
  critical: msg("24 小时内"),
  warning: msg("72 小时内"),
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
function Building({ item, now }: { item: Structure; now: number }) {
  const level = fuelLevel(item.fuel_expires, now);
  return (
    <article className="mn-card co-building">
      <header>
        <EveImage kind="type" id={item.type_id} variation="render" />
        <div>
          <h3>{item.name || msg("未命名建筑")}</h3>
          <small>{typeName(item)}</small>
        </div>
      </header>
      <div className="co-horizon">
        <span>
          <MapPin size={16} />{" "}
          {item.solar_system_name ||
            (item.solar_system_id === "0"
              ? msg("未知星系")
              : item.solar_system_id)}
        </span>
        <span>
          {Object.hasOwn(stateNames, item.state)
            ? stateNames[item.state]
            : item.state || msg("未知")}
        </span>
      </div>
      <div className="co-fuel">
        <div>
          <small>
            <Fuel size={15} />
            {msg("燃料到期")}
          </small>
          <time dateTime={level === "unknown" ? undefined : item.fuel_expires}>
            {chinaDate(item.fuel_expires)}
          </time>
        </div>
        <Status tone={tones[level]}>{warnings[level]}</Status>
      </div>
      {level !== "unknown" && item.fuel_expires && (
        <div aria-hidden="true" className="mt-fuel" data-level={level}>
          <i
            style={{
              width:
                Math.max(
                  0,
                  Math.min(
                    100,
                    ((Date.parse(item.fuel_expires) - now) / (30 * 86400000)) *
                      100,
                  ),
                ) + "%",
            }}
          />
        </div>
      )}
      {item.unanchors_at && (
        <div className="co-horizon">
          <span>{msg("拆除时间")}</span>
          <time>{chinaDate(item.unanchors_at)}</time>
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
            {msg("服务")} · {item.services.length} <ChevronDown size={16} />
          </summary>
          {item.services.map((s) => (
            <div className="co-horizon" key={s.name}>
              <span>{s.name}</span>
              <span>
                {Object.hasOwn(stateNames, s.state)
                  ? stateNames[s.state]
                  : s.state || msg("未知")}
              </span>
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
  const rows = buildingList(items, corp, type, keyword, alerts, now);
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
      <div className="co-bar">
        <SearchBox
          label={msg("搜索建筑、星系或类型")}
          value={keyword}
          onChange={search}
        />
        {!invalid && (
          <>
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
              variant={alerts ? "default" : "outline"}
              aria-pressed={alerts}
              onClick={() => patch({ alerts: alerts ? "" : "1" })}
            >
              <AlertTriangle size={16} />
              {msg("只看告警")} · {alertCount}
            </Button>
          </>
        )}
        <Refresh pending={q.isFetching} onClick={() => void q.refetch()} />
        <small>{msg("北京时间")}</small>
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
              <EveImage kind="corporation" id={id} />
              <h2>{corps.get(id) || "#" + id}</h2>
              <small>{msg("共 {0} 个建筑", group.length)}</small>
              <small>
                {msg("最近同步")}{" "}
                {chinaDate(
                  group.reduce((a, b) =>
                    Date.parse(a.observed_at) > Date.parse(b.observed_at)
                      ? a
                      : b,
                  ).observed_at,
                )}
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

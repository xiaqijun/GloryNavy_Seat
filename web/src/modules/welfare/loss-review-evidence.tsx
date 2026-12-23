import { useState, type ReactNode } from "react";
import { EveImage } from "@/components/eve-image";
import { gameTerm } from "@/lib/eve-terminology";
import { getLocale, msg } from "@/lib/i18n";
import type { Appraisal, Line } from "@/modules/market/api";
import { date, type Loss } from "./api";
import { LossAttackers } from "./loss-browser";

type Item = Loss["items"][number];
const slots = ["ship", "high", "medium", "low", "rig", "subsystem", "service", "drone_bay", "fighter_bay", "cargo", "other"] as const;
type Group = typeof slots[number];
const mounts = [
  ["high", "HiSlot", 27], ["medium", "MedSlot", 19], ["low", "LoSlot", 11],
  ["rig", "RigSlot", 92], ["subsystem", "SubSystemSlot", 125], ["service", "ServiceSlot", 164],
] as const;

function group(slot: string): Group {
  const root = slot.split("/")[0];
  const flag = Number(root);
  for (const [key, prefix, start] of mounts) {
    if ((flag >= start && flag < start + 8) || root.startsWith(prefix)) return key;
  }
  if (root === "DroneBay" || flag === 87) return "drone_bay";
  if (root === "FighterBay" || flag === 158) return "fighter_bay";
  if (root === "Cargo" || root === "cargo" || flag === 5) return "cargo";
  return "other";
}
function slotName(key: Group) {
  return key === "ship" ? msg("舰船") : key === "other" ? msg("其他物品") : gameTerm("slots", key);
}

type Row = {
  id: string;
  name: string;
  quantity: bigint;
  destroyed: number;
  dropped: number;
  twiceMinor: bigint;
  missing?: string;
  observed?: string;
};
function gap(line: Line) {
  if (line.mid !== null) return;
  if (line.status === "missing_orders" && line.sell !== null) return msg("缺买单");
  if (line.status === "missing_orders" && line.buy !== null) return msg("缺卖单");
  return msg("未计价");
}
const cents = (amount: string) => BigInt(amount.replace(".", ""));

function inventory(loss: Loss | undefined, market?: Appraisal, gapsOnly = false) {
  const groups = new Map<Group, Map<string, Row>>();
  function row(category: Group, item: Item | Line, missing?: string) {
    const bucket = groups.get(category) ?? new Map<string, Row>();
    groups.set(category, bucket);
    const key = item.type_id + ":" + (missing ?? "");
    const value = bucket.get(key) ?? {
      id: item.type_id, name: item.name, quantity: 0n, destroyed: 0, dropped: 0, twiceMinor: 0n, missing,
    };
    value.quantity += BigInt(item.quantity);
    bucket.set(key, value);
    return value;
  }
  if (market) {
    market.lines.forEach((line, i) => {
      if (gapsOnly && line.mid !== null) return;
      // The market snapshot starts with the hull. A mismatching row is not evidence of a slot.
      const item = loss?.items[i - 1];
      const category = i === 0 && line.type_id === loss?.ship_type_id
        ? "ship" : item?.type_id === line.type_id ? group(item.slot) : "other";
      const value = row(category, line, gap(line));
      value.observed = line.observed_at || undefined;
      // Buy/sell totals already include quantity. Preserve half cents until grouped.
      if (line.mid !== null) value.twiceMinor += line.buy !== null && line.sell !== null
        ? cents(line.buy) + cents(line.sell) : 2n * cents(line.mid);
    });
  } else {
    for (const item of loss?.items || []) {
      const value = row(group(item.slot), item);
      value.dropped += item.dropped;
      value.destroyed += item.destroyed;
    }
  }
  return groups;
}

function subtotal(value: bigint) {
  const minor = (value + 1n) / 2n;
  const fraction = minor % 100n;
  return (minor / 100n).toLocaleString(getLocale()) + (fraction ? "." + String(fraction).padStart(2, "0") : "");
}

function Inventory({ loss, market, gapsOnly }: { loss?: Loss; market?: Appraisal; gapsOnly?: boolean }) {
  const groups = inventory(loss, market, gapsOnly);
  if (!groups.size) return null;
  return (
    <table className="loss-inventory" data-market={!!market} aria-label={market ? msg("逐项核价") : msg("装备与货物")}>
      <thead><tr>
        <th scope="col">{msg("物品")}</th>
        <th scope="col">{market ? msg("数量") : msg("损毁")}</th>
        <th scope="col">{market ? msg("小计 / ISK") : msg("掉落")}</th>
      </tr></thead>
      {slots.map((key) => {
        const bucket = groups.get(key);
        return bucket && <tbody key={key}>
          <tr><th scope="rowgroup" colSpan={3}>{slotName(key)}</th></tr>
          {Array.from(bucket, ([id, item]) => <tr key={id}>
            <th scope="row"><span><EveImage kind="type" id={item.id} />{item.name || "#" + item.id}</span></th>
            {market ? <>
              <td>{item.quantity.toLocaleString(getLocale())}</td>
              <td data-gap={!!item.missing} title={item.observed ? date(item.observed) : undefined}>
                {item.missing || subtotal(item.twiceMinor)}
              </td>
            </> : <>
              <td>{item.destroyed ? item.destroyed.toLocaleString(getLocale()) : "—"}</td>
              <td>{item.dropped ? item.dropped.toLocaleString(getLocale()) : "—"}</td>
            </>}
          </tr>)}
        </tbody>;
      })}
    </table>
  );
}

export function LossMarket({ market, loss, gaps, missing, choose }: {
  market: Appraisal; loss?: Loss; gaps: number; missing: boolean; choose: (missing: boolean) => void;
}) {
  const count = new Set(market.lines.map(line => line.type_id)).size;
  return <>
    {!!gaps && <div className="loss-price-switch" role="group" aria-label={msg("报价范围")}>
      <button type="button" aria-pressed={!missing} onClick={() => choose(false)}>{msg("全部 {0} 种", String(count))}</button>
      <button type="button" aria-pressed={missing} onClick={() => choose(true)}>{msg("未计价 {0} 种", String(gaps))}</button>
    </div>}
    <Inventory market={market} loss={loss} gapsOnly={missing && !!gaps} />
  </>;
}

function rackBlocks(items: Item[]) {
  const blocks = mounts.map(([key]) => {
    const positions = new Map<string, Item[]>();
    for (const item of items) {
      if (group(item.slot) !== key) continue;
      const root = item.slot.split("/")[0];
      const entries = positions.get(root) ?? [];
      // A nested charge shares its module's mount. Do not guess by type ID.
      if (item.slot.includes("/")) entries.push(item);
      else entries.unshift(item);
      positions.set(root, entries);
    }
    return { key, positions: [...positions].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })) };
  }).filter(b => b.positions.length);
  if (!blocks.length) return [];
  const count = blocks.reduce((total, block) => total + block.positions.length, 0);
  const step = (360 - 13 * blocks.length) / count;
  let angle = -step * (blocks[0].positions.length - 1) / 2;
  return blocks.map(({ key, positions }) => {
    const start = angle - step / 2;
    const nodes = positions.map(([slot, entries]) => {
      const node = { slot, entries, main: entries[0], radians: angle * Math.PI / 180 };
      angle += step;
      return node;
    });
    angle += 13;
    return { key, nodes, start, sweep: step * nodes.length, size: Math.min(12.3, step * 0.67) };
  });
}

export function LossRack({ loss, fitting = false }: {
  loss: Pick<Loss, "ship_type_id" | "ship_name" | "items">;
  fitting?: boolean;
}) {
  const blocks = rackBlocks(loss.items);
  const [pin, setPin] = useState("");
  const [hover, setHover] = useState("");
  const active = blocks.flatMap(block => block.nodes).find(node => node.slot === (hover || pin));
  if (!blocks.length) return null;
  return <div className="loss-rack" role="group" aria-label={loss.ship_name}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) { setPin(""); setHover(""); } }}
    onKeyDown={e => { if (e.key === "Escape" && active) { e.stopPropagation(); setHover(""); setPin(""); } }}>
    <svg viewBox="0 0 240 240" aria-hidden="true">
      <circle cx="120" cy="120" r="116" />
      <circle cx="120" cy="120" r="76" pathLength="360" strokeDasharray=".85 2.15" strokeWidth={4} />
      {blocks.map(({ key, start, sweep }) =>
        <circle key={key} cx="120" cy="120" r="98" strokeWidth={31} transform={`rotate(${start - 90} 120 120)`}
          pathLength="360" strokeDasharray={sweep + " 360"} />)}
    </svg>
    <EveImage className="loss-hull" kind="type" id={loss.ship_type_id} variation="render" />
    {blocks.flatMap(({ key, nodes, size }) => nodes.map(({ slot, main, entries, radians }) => {
      const status = main.dropped ? msg("掉落") : msg("损毁");
      const label = [slotName(key), fitting ? "" : status, ...entries.map(x => x.name + " × " + x.quantity)].filter(Boolean).join(" · ");
      return <button key={slot} type="button" aria-label={label} aria-pressed={pin === slot} data-saved={!!main.dropped}
        style={{ left: (50 + 40.83 * Math.sin(radians)) + "%", top: (50 - 40.83 * Math.cos(radians)) + "%", width: size + "%" }}
        onMouseEnter={() => setHover(slot)} onMouseLeave={() => setHover("")}
        onFocus={e => { if (e.currentTarget.matches(":focus-visible")) setHover(slot); }}
        onClick={() => { setHover(""); setPin(old => old === slot ? "" : slot); }}>
        <EveImage kind="type" id={main.type_id} />
      </button>;
    }))}
    {active && <div className="loss-slot-info" aria-hidden="true">
      <span>{slotName(group(active.main.slot))}{!fitting && <> · {active.main.dropped ? msg("掉落") : msg("损毁")}</>}</span>
      <b>{active.main.name}</b>
      {active.entries.slice(1).map((entry, i) => <span key={i}>{entry.name} × {entry.quantity}</span>)}
    </div>}
  </div>;
}

export function LossReport({ loss, children }: { loss: Loss; children?: ReactNode }) {
  return <div className="loss-report">
    <div className="loss-report-id"><b>KM #{loss.id}</b>
      {loss.damage_taken !== undefined && <span>{msg("承受伤害")} {loss.damage_taken.toLocaleString(getLocale())}</span>}
    </div>
    <div className="loss-report-grid">
      <section tabIndex={0} aria-label={msg("舰船配装与物品")}>
        <LossRack loss={loss} />
        <Inventory loss={loss} />
        {children}
      </section>
      <LossAttackers loss={loss} />
    </div>
  </div>;
}

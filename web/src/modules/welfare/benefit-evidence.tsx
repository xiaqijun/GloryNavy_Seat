import { useQueries, useQuery } from "@tanstack/react-query";
import { EveImage } from "@/components/eve-image";
import { getLocale, msg } from "@/lib/i18n";
import { isFit, names } from "@/modules/fittings/api";
import { slotNames, type Fit, type Slot } from "@/modules/fittings/model";
import { date, type Detail, type GrowthRewards } from "./api";
import { LossRack } from "./loss-review-evidence";
import "./loss-review.css";

type SkillCheck = {
  skill_id: string;
  name: string;
  required: number;
  trained: number | null;
};

function isCheck(value: unknown): value is SkillCheck {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<SkillCheck>;
  const level = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 5;
  return typeof row.skill_id === "string" && typeof row.name === "string" &&
    level(row.required) && (row.trained === null || level(row.trained));
}

function snapshotName(skill: SkillCheck) {
  const name = skill.name.trim();
  return name === skill.skill_id || /^(?:技能|skill)?\s*#\s*\d*$/i.test(name) ? "" : name;
}

function SkillRows({ checks, types }: { checks: SkillCheck[]; types?: Map<string, string> }) {
  return <>{checks.map((skill, i) => (
    <tr key={skill.skill_id + ":" + i}>
      <th scope="row">{snapshotName(skill) || types?.get(skill.skill_id) || "#" + skill.skill_id}</th>
      <td data-short={skill.trained === null || skill.trained < skill.required}>
        {skill.trained !== null && <span className="benefit-level" aria-hidden="true">
          {[1, 2, 3, 4, 5].map(n => <i key={n} data-on={n <= (skill.trained ?? 0)} />)}
        </span>}
        {skill.trained ?? "—"}
      </td>
      <td>{skill.required}</td>
    </tr>
  ))}</>;
}

function SkillNameLookup({ checks, ids }: { checks: SkillCheck[]; ids: string[] }) {
  // SDE supplies display labels only. Levels and eligibility remain the frozen observations.
  const lookups = useQueries({
    queries: Array.from({ length: Math.ceil(ids.length / 512) }, (_, i) => {
      const batch = ids.slice(i * 512, (i + 1) * 512);
      return {
        queryKey: ["fittings", "names", getLocale(), batch],
        queryFn: ({ signal }: { signal: AbortSignal }) => names(batch, signal),
        staleTime: 3_600_000, retry: false,
      };
    }),
  });
  const types = new Map<string, string>();
  for (const lookup of lookups) {
    for (const type of lookup.data ?? []) types.set(type.id, type.name.trim());
  }
  return <SkillRows checks={checks} types={types} />;
}

export function BenefitSkills({ evidence }: { evidence: NonNullable<Detail["skill_evidence"]> }) {
  // Older applications retain the result but may not contain per-skill observations.
  const checks = "checks" in evidence && Array.isArray(evidence.checks) ? evidence.checks.filter(isCheck) : [];
  const missing = [...new Set(checks.filter(s => !snapshotName(s) && /^[1-9]\d*$/.test(s.skill_id)).map(s => s.skill_id))];
  const passed = evidence.state === "met";
  return <div className="benefit-skills">
    <div>
      <strong data-passed={passed}>
        {Number.isInteger(evidence.total) && evidence.total > 0 && Number.isInteger(evidence.met)
          ? msg("{0} / {1} 项满足", String(evidence.met), String(evidence.total))
          : passed ? msg("达标") : ["unmet", "missing"].includes(evidence.state) ? msg("未达标") : msg("需核对")}
      </strong>
      {evidence.observed_at && <time dateTime={evidence.observed_at}>{date(evidence.observed_at)}</time>}
    </div>
    {!!checks.length && <table className="benefit-table" aria-label={msg("技能要求")}>
      <thead><tr><th>{msg("技能")}</th><th>{msg("当前")}</th><th>{msg("要求等级")}</th></tr></thead>
      <tbody>{missing.length
        ? <SkillNameLookup checks={checks} ids={missing} />
        : <SkillRows checks={checks} />}
      </tbody>
    </table>}
  </div>;
}

type Fitting = GrowthRewards["fittings"][number];
const mounts: Partial<Record<Slot, string>> = {
  high: "HiSlot", medium: "MedSlot", low: "LoSlot", rig: "RigSlot",
  subsystem: "SubSystemSlot", service: "ServiceSlot",
};

function Loadout({ fit, name }: { fit: Fit; name: string }) {
  // Look up display names only. Never replace the frozen fitting with the current library entry.
  const ids = [...new Set(fit.items.map(i => i.type_id))];
  const lookup = useQuery({
    queryKey: ["fittings", "names", getLocale(), ids],
    queryFn: ({ signal }) => names(ids, signal),
    enabled: ids.length > 0, staleTime: 3_600_000, retry: false,
  });
  const types = new Map(lookup.data?.map(t => [t.id, t.name]));
  const groups = new Map<Slot, Map<string, { id: string; name: string; quantity: number }>>();
  const items = fit.items.map(i => {
    const bucket = groups.get(i.slot) ?? new Map();
    groups.set(i.slot, bucket);
    const title = ("name" in i && typeof i.name === "string" && i.name) || types.get(i.type_id) || "#" + i.type_id;
    const key = [i.type_id, i.state, i.charge_id].join(":");
    const row = bucket.get(key) ?? { id: i.type_id, name: title, quantity: 0 };
    row.quantity += i.quantity;
    bucket.set(key, row);
    return {
      slot: (mounts[i.slot] ?? i.slot) + i.index, type_id: i.type_id,
      name: title, quantity: i.quantity, destroyed: 0, dropped: 0,
    };
  });
  return <div className="benefit-loadout">
    {items.some(i => i.slot.includes("Slot")) ?
      <LossRack fitting loss={{ ship_type_id: fit.ship_type_id, ship_name: name, items }} /> :
      <EveImage kind="type" id={fit.ship_type_id} variation="render" />}
    {items.length > 0 && <table className="benefit-table" aria-label={msg("装配物品")}>
      <thead><tr><th>{msg("物品")}</th><th>{msg("数量")}</th></tr></thead>
      {(Object.keys(slotNames) as Slot[]).map(slot => {
        const rows = groups.get(slot);
        return rows && <tbody key={slot}>
          <tr><th scope="rowgroup" colSpan={2}>{slotNames[slot]}</th></tr>
          {[...rows].map(([key, row]) => <tr key={key}>
            <th scope="row"><span><EveImage kind="type" id={row.id} />{row.name}</span></th>
            <td>{row.quantity.toLocaleString(getLocale())}</td>
          </tr>)}
        </tbody>;
      })}
    </table>}
  </div>;
}

export function BenefitFittings({ fittings }: { fittings: Fitting[] }) {
  return <>{fittings.map(f => {
    const name = f.name || "#" + f.fitting_id;
    return <section className="benefit-fit" key={f.fitting_id}>
      <div><strong>{name} × {f.quantity}</strong>{f.version && <span>{msg("版本")} {f.version}</span>}</div>
      {isFit(f.fit) ? <Loadout fit={f.fit} name={name} /> : <p>{msg("暂无物品明细")}</p>}
    </section>;
  })}</>;
}

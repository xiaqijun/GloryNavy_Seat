import { FormTextArea } from "@/components/ui/form-fields";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Box,
  Copy,
  ChevronDown,
  Layers,
  Package,
  Orbit,
  Cpu,
  ListMinus,
  ListPlus,
} from "lucide-react";
import { slotNames } from "@/modules/fittings/model";
import { msg } from "@/lib/i18n";
import { memberDetailsPath } from "@/lib/use-member-character";
import { useToast } from "@/components/ui/toast-context";
import {
  Library,
  type BrowserProps,
  type SlotView,
} from "@/modules/fittings/library-page";
import type { Session } from "@/modules/identity/api";
import { Split } from "../corporation/split";
import { useCompact } from "../corporation/hooks";
import { Button } from "../../ui";
import "../corporation/corporation.css";
import "./services.css";
function Browser({
  children: [toolbar, list, details],
  selected,
}: BrowserProps) {
  return (
    <Split
      kind="fittings"
      selected={selected}
      list={
        <div className="mt-fitting-browser">
          {toolbar}
          {list}
        </div>
      }
      details={details}
    />
  );
}
const Slots: SlotView = ({ groups, eft }) => {
  const compact = useCompact();
  const toast = useToast();
  const [override, setOverride] = useState<Record<string, boolean>>({});
  const [error, showError] = useState(false);
  const opened = groups.map(
    ({ label }, i) => override[label] ?? (!compact || i < 2),
  );
  const full = opened.every(Boolean);
  const slots = groups.map((group, index) => ({ ...group, index }));
  const mainSlots = [slotNames.high, slotNames.medium, slotNames.low];
  const primary = slots.filter((slot) => mainSlots.includes(slot.label));
  const secondary = slots.filter((slot) => !mainSlots.includes(slot.label));
  const columns = [primary, secondary].filter((column) => column.length);
  const symbols = new Map([
    ...mainSlots.map((label) => [label, Layers] as const),
    [slotNames.cargo, Package],
    [slotNames.drone_bay, Orbit],
    [slotNames.rig, Cpu],
  ]);
  const copy = async () => {
    if (!eft) return;
    try {
      await navigator.clipboard.writeText(eft);
      showError(false);
      toast.success(msg("已复制"));
    } catch {
      showError(true);
    }
  };
  return (
    <div className="sv-slots">
      <div className="sv-tools">
        <h2>{msg("舰船装备")}</h2>
        {eft && (
          <Button variant="outline" onClick={() => void copy()}>
            <Copy size={16} />
            {msg("复制 EFT")}
          </Button>
        )}
        {!!groups.length && (
          <Button
            variant="ghost"
            onClick={() =>
              setOverride(
                Object.fromEntries(groups.map((g) => [g.label, !full])),
              )
            }
          >
            {full ? <ListMinus size={16} /> : <ListPlus size={16} />}
            {full ? msg("全部收起") : msg("全部展开")}
          </Button>
        )}
      </div>
      {error && (
        <label>
          {msg("复制失败，请手动复制")}
          <FormTextArea
            value={eft}
            readOnly
            onFocus={(e) => e.target.select()}
          />
        </label>
      )}
      <div className="library-fitting-groups">
        {columns.map((column) => (
          <div key={column[0].label} className="sv-slot-stack">
            {column.map(({ label, rows, index: i }) => {
              const Icon = symbols.get(label) ?? Box;
              return (
                <section key={label}>
                  <h3>
                    <button
                      type="button"
                      aria-expanded={opened[i]}
                      onClick={() =>
                        setOverride({ ...override, [label]: !opened[i] })
                      }
                    >
                      <Icon size={17} aria-hidden />
                      {label}
                      <span>{rows.length}</span>
                      <ChevronDown size={16} />
                    </button>
                  </h3>
                  {opened[i] && rows}
                </section>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
};
export default function Loadouts({ session }: { session: Session }) {
  const [params] = useSearchParams(),
    member = params.get("member") || "";
  return (
    <div className="sv-root sv-fittings">
      {member && (
        <Link
          className="mn-link"
          to={memberDetailsPath(member, params.get("character") || undefined)}
        >
          <ArrowLeft size={16} />
          {msg("返回成员资料")}
        </Link>
      )}
      <Library
        key={member}
        member={member}
        userId={session.user_id}
        csrf={session.csrf_token}
        Browser={Browser}
        Slots={Slots}
      />
    </div>
  );
}

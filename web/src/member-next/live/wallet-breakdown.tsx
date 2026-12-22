import { useState } from "react";
import { msg } from "@/lib/i18n";
import { Segments } from "../ui";
import { type Report, whole, mask, summaryISK } from "./ledger";

const colors = [
  "--option-ink",
  "--info",
  "--iris",
  "--success",
  "--destructive",
  "--muted",
];

type Side = "income" | "expense";

export function WalletBreakdown({
  data,
  hidden,
  side,
  change,
  selected,
  pick,
}: {
  data: Report;
  hidden: boolean;
  side: Side;
  change: (side: Side) => void;
  selected?: string;
  pick: (label?: string) => void;
}) {
  const [hover, setHover] = useState("");
  const total = data[side];
  let offset = 0;
  const parts = hidden
    ? []
    : data.composition[side].map((p, index) => {
        const percent = (100 * Number(p.amount)) / Number(total);
        const color = "var(" + colors[index % colors.length] + ")";
        const stop = color + " " + offset + "% " + (offset + percent) + "%";
        offset += percent;
        return { ...p, color, stop, percent: Number(percent.toFixed(1)) + "%" };
      });
  const focus = parts.find((p) => p.label === (hover || selected));
  return (
    <section className="mn-card lm-breakdown">
      <div className="lm-stat-heading">
        <h2>{msg("收支构成")}</h2>
        <Segments<Side>
          label={msg("分类方向")}
          value={side}
          items={[
            { id: "income", label: msg("收入") },
            { id: "expense", label: msg("支出") },
          ]}
          onChange={(value) => {
            setHover("");
            change(value);
          }}
        />
      </div>
      {hidden || !parts.length ? (
        <div className="lm-mask">{hidden ? mask : msg("暂无流水")}</div>
      ) : (
        <div className="lm-split">
          <div
            className="mt-donut"
            style={{
              background:
                "conic-gradient(" + parts.map((p) => p.stop).join(",") + ")",
            }}
            aria-hidden
          >
            <div>
              <span>
                {focus?.label ??
                  (side === "income" ? msg("总收入") : msg("总支出"))}
              </span>
              <b>{focus?.percent ?? summaryISK(total, true)}</b>
            </div>
          </div>
          <div className="lm-parts">
            {parts.map((p) => (
              <button
                key={p.label}
                type="button"
                aria-pressed={selected === p.label}
                aria-label={
                  p.label + " " + whole(p.amount) + " ISK " + p.percent
                }
                title={p.label + " · " + whole(p.amount) + " ISK"}
                onMouseEnter={() => setHover(p.label)}
                onMouseLeave={() => setHover("")}
                onFocus={() => setHover(p.label)}
                onBlur={() => setHover("")}
                onClick={() => pick(selected === p.label ? undefined : p.label)}
              >
                <i style={{ background: p.color }} aria-hidden />
                <span>{p.label}</span>
                <strong>{summaryISK(p.amount, true)}</strong>
                <small>{p.percent}</small>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

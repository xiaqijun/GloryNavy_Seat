import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, Eye, EyeOff, RefreshCw } from "lucide-react";
import { Popover } from "radix-ui";
import { getLocale, msg } from "@/lib/i18n";
import { APIError } from "@/lib/http";
import { IconAction } from "@/components/ui/icon-action";
import { StateBlock } from "../ui";
import { daysBack, localDay, type MoneyControls } from "./period";
import { PeriodPicker } from "./period-picker";
import { mask, whole, type Report } from "./ledger";
export function Loading() {
  return <StateBlock state="loading" title={msg("正在读取")} />;
}
export function Failure({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const denied = error instanceof APIError && error.status === 403;
  return (
    <StateBlock
      state={denied ? "denied" : "error"}
      title={
        denied
          ? msg("当前身份无权查看该页面")
          : error instanceof APIError
            ? error.message
            : msg("读取失败，请重试")
      }
      action={msg("重试")}
      onAction={retry}
    />
  );
}
export function Refresh({
  pending,
  onClick,
}: {
  pending: boolean;
  onClick: () => void;
}) {
  return (
    <IconAction
      type="button"
      label={pending ? msg("正在刷新") : msg("刷新")}
      disabled={pending}
      aria-busy={pending}
      onClick={onClick}
    >
      <RefreshCw className={pending ? "mn-spinner" : ""} size={17} />
    </IconAction>
  );
}
export function Privacy({ money }: { money: MoneyControls }) {
  return (
    <IconAction
      label={money.hidden ? msg("显示金额") : msg("隐藏金额")}
      onClick={money.toggle}
    >
      {money.hidden ? <EyeOff /> : <Eye />}
    </IconAction>
  );
}
export function Period({ money }: { money: MoneyControls }) {
  const {
    period: { value, change },
  } = money;
  const [open, setOpen] = useState(false);
  const [beside, setBeside] = useState(false);
  useEffect(() => {
    const shortDesktop = window.matchMedia("(min-width: 1111px) and (max-height: 657px)");
    const sync = () => setBeside(shortDesktop.matches);
    sync();
    shortDesktop.addEventListener("change", sync);
    return () => shortDesktop.removeEventListener("change", sync);
  }, []);
  const today = localDay(new Date());
  const options = [7, 14, 30];
  const selected = options.find(
    (n) => value.until === today && value.from === daysBack(n, today).from,
  );
  const range = value.from + " – " + value.until;
  const currentYear = value.from.slice(0, 4) === today.slice(0, 4);
  const short = (day: string) =>
    new Date(day + "T12:00:00").toLocaleDateString(getLocale(), {
      month: "2-digit",
      day: "2-digit",
    });
  return (
    <div className="lm-period">
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          type="button"
          className="ui-select-trigger"
          aria-label={msg("统计周期")}
          aria-description={range}
          title={range}
        >
          <span className="ui-select-value">
            {selected ? (
              msg("近 {0} 天", selected)
            ) : value.from === value.until ? (
              value.from
            ) : currentYear ? (
              short(value.from) + "–" + short(value.until)
            ) : (
              <>
                {value.from}
                <br />
                {value.until}
              </>
            )}
          </span>
          <ChevronDown className="ui-select-chevron" size={16} aria-hidden />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            className="mn-popup lm-period-picker"
            aria-label={msg("统计周期")}
            side={beside ? "left" : "bottom"}
            align={beside ? "start" : "end"}
            sideOffset={6}
            collisionPadding={8}
          >
            <PeriodPicker
              value={value}
              today={today}
              presets={options}
              selected={selected}
              apply={(range) => {
                setOpen(false);
                change(range);
              }}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
export type ChartMode = "balance" | "net" | "flow";
export type ChartStyle = "line" | "bar" | "table";
export function Trend({
  report,
  mode,
  style = "line",
  hidden,
}: {
  report: Report;
  mode: ChartMode;
  style?: ChartStyle;
  hidden: boolean;
}) {
  if (hidden) return <div className="lm-mask">{mask}</div>;
  const points = report.points;
  if (!points.length || (mode === "balance" && report.balance == null))
    return <StateBlock state="empty" title={msg("暂无余额记录")} />;
  if (!report.entries.length && mode !== "balance")
    return <StateBlock state="empty" title={msg("暂无符合条件的记录")} />;
  const series =
    mode === "flow"
      ? [points.map((p) => p.income), points.map((p) => p.expense)]
      : [points.map((p) => p[mode] ?? 0)];
  const labels =
    mode === "flow"
      ? [msg("收入"), msg("支出")]
      : [mode === "balance" ? msg("余额") : msg("净收入")];
  const colors =
    mode === "flow"
      ? ["var(--success)", "var(--destructive)"]
      : ["var(--primary)"];
  const axis = series.flat();
  const low = Math.min(...axis),
    high = Math.max(...axis);
  const floor = style === "bar" || mode !== "balance" ? Math.min(0, low) : low;
  const ceil = style === "bar" ? Math.max(0, high) : high;
  const x = (i: number) => ((i + 0.5) * 800) / points.length;
  const y = (n: number) =>
    ceil === floor ? 103 : 185 - ((n - floor) * 164) / (ceil - floor);
  const format = (v: number) =>
    new Intl.NumberFormat(getLocale(), {
      maximumFractionDigits: 1,
      notation: "compact",
    }).format(v);
  if (style === "table")
    return (
      <div className="lm-chart-table">
        <table>
          <thead>
            <tr>
              <th>{msg("日期")}</th>
              {labels.map((l) => (
                <th key={l}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((p, i) => (
              <tr key={p.day}>
                <td>{p.day}</td>
                {series.map((s, j) => (
                  <td key={labels[j]}>{whole(String(s[i]))}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  return (
    <div
      className="lm-chart"
      role="img"
      aria-label={
        labels.join(" / ") +
        " · " +
        points[0].day +
        " – " +
        points[points.length - 1].day
      }
    >
      <div className="lm-axis">
        {ceil === floor ? (
          <span>{format(ceil)}</span>
        ) : (
          [ceil, (ceil + floor) / 2, floor].map((n, i) => (
            <span key={i}>{format(n)}</span>
          ))
        )}
      </div>
      <svg viewBox="0 0 800 206" preserveAspectRatio="none" aria-hidden="true">
        {[21, 103, 185].map((v) => (
          <path
            key={v}
            d={"M0 " + v + "h800"}
            stroke="var(--border)"
            strokeDasharray="5 4"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {series.map((s, j) => {
          const line = s
            .map((n, i) => (i ? "L" : "M") + x(i) + " " + y(n))
            .join(" ");
          const width = ((800 / s.length) * 0.75) / series.length;
          return (
            <g key={labels[j]} fill={colors[j]}>
              {style === "bar" ? (
                s.map((n, i) => (
                  <rect
                    key={i}
                    x={x(i) + width * (j - series.length / 2)}
                    y={Math.min(y(n), y(0))}
                    width={width}
                    height={Math.abs(y(n) - y(0))}
                  />
                ))
              ) : (
                <>
                  {mode === "balance" && (
                    <path
                      d={
                        line + "L" + x(s.length - 1) + " 196L" + x(0) + " 196Z"
                      }
                      fillOpacity=".1"
                    />
                  )}
                  <path
                    d={line}
                    fill="none"
                    stroke={colors[j]}
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                  {s.length <= 31 &&
                    s.map((n, i) => (
                      <circle
                        key={i}
                        cx={x(i)}
                        cy={y(n)}
                        r={s.length === 1 ? 5 : 2.7}
                      >
                        <title>
                          {points[i].day +
                            " · " +
                            labels[j] +
                            " " +
                            whole(String(n))}
                        </title>
                      </circle>
                    ))}
                </>
              )}
            </g>
          );
        })}
      </svg>
      <div className="lm-dates">
        {[
          ...new Set([
            0,
            Math.round((points.length - 1) / 3),
            Math.round(((points.length - 1) * 2) / 3),
            points.length - 1,
          ]),
        ].map((i) => (
          <span key={i}>{points[i].day.slice(5).replace("-", "/")}</span>
        ))}
      </div>
    </div>
  );
}
export function Pair({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div>
      <small>{label}</small>
      <b>{children}</b>
    </div>
  );
}

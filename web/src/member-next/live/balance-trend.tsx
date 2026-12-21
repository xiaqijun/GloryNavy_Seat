import { useCallback, useEffect, useRef } from "react";
import { color, graphic, init, use as registerCharts } from "echarts/core";
import { LineChart, BarChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { comparisonOption } from "@/components/charts/theme";
import { getLocale, msg } from "@/lib/i18n";
import { useResolvedTheme } from "@/lib/theme";
import type { Report } from "./ledger";
import { balanceScale } from "./balance-scale";

registerCharts([LineChart, BarChart, GridComponent, TooltipComponent, SVGRenderer]);

type Points = Report["points"];

export default function BalanceTrend({ points }: { points: Points }) {
  const ref = useRef<HTMLDivElement>(null);
  const theme = useResolvedTheme();
  const locale = getLocale();
  const last = points.length - 1;
  const describe = useCallback((index: number) => {
    const { day, balance, net } = points[index];
    const isk = (v: number) => (Math.trunc(v) || 0).toLocaleString(locale) + " ISK";
    return [
      day,
      msg("余额") + "   " + (balance === null ? "—" : isk(balance)),
      msg("净变化") + "   " + (net >= 1 ? "+" : "") + isk(net),
    ].join("\n");
  }, [points, locale]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const chart = init(el, undefined, { renderer: "svg" });
    const balances = points.flatMap(p => p.balance === null ? [] : [Math.trunc(p.balance)]);
    const peak = Math.max(...points.map(p => Math.abs(p.net)));
    const dates = points.map(p => p.day);
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const draw = () => {
      const { clientWidth: width, clientHeight: height } = el;
      if (!width || !height) return;
      const base = comparisonOption(el, []);
      const style = getComputedStyle(el);
      const token = (name: string) => style.getPropertyValue(name).trim();
      const line = token(theme === "dark" ? "--primary" : "--info");
      const mint = token("--success");
      const rose = token("--destructive");
      const border = token("--border");
      const strip = height >= 200 && width >= 400 && peak > 0 && last > 0 && last < 60;
      const band = Math.min(88, Math.round(height * 0.2));
      const scale = balanceScale(balances, height < 180 ? 2 : 4);
      const label = base.xAxis.axisLabel;
      const longest = Math.max(...balances.map(v => scale.format(v).length));
      const left = Math.max(strip ? (locale === "en" ? 80 : 54) : 40, 12 + longest * 7);
      const inset = { left, right: 20 };
      const categories = {
        type: "category", data: dates, boundaryGap: true,
        axisLine: { show: false }, axisTick: { show: false },
      };
      const sections = Math.max(1, Math.min(last, Math.floor((width - left - 40) / 84)));
      const ticks = new Set(Array.from({ length: sections + 1 }, (_, i) => Math.round(i * last / sections)));
      const dateLabels = {
        ...label, margin: 10,
        interval: (i: number) => ticks.has(i),
        formatter: (day: string) => day.slice(5).replace("-", "/"),
      };
      chart.resize();
      chart.setOption({
        ...base,
        grid: [
          { ...inset, top: 12, bottom: strip ? band + 42 : 26 },
          ...(strip ? [{ ...inset, bottom: 26, height: band }] : []),
        ],
        axisPointer: { link: [{ xAxisIndex: "all" }] },
        tooltip: {
          trigger: "axis", confine: true, renderMode: "richText",
          backgroundColor: token("--card"), borderColor: border,
          textStyle: { ...base.textStyle, fontSize: 13 },
          formatter: (items: { dataIndex: number }[]) => describe(items[0].dataIndex),
        },
        xAxis: [
          { ...categories, axisLabel: strip ? { show: false } : dateLabels },
          ...(strip ? [{ ...categories, gridIndex: 1, axisLabel: dateLabels }] : []),
        ],
        yAxis: [
          {
            type: "value", splitLine: base.xAxis.splitLine, ...scale.axis,
            axisLabel: { ...label, formatter: scale.format },
          },
          ...(strip ? [{
            type: "value", gridIndex: 1, min: -peak, max: peak, interval: peak,
            axisLabel: { ...label, formatter: (v: number) => v === 0 ? msg("净变化") : "" },
            splitLine: { lineStyle: { color: ["transparent", border, "transparent"] } },
          }] : []),
        ],
        series: [
          {
            type: "line", name: msg("余额"),
            data: balances, smooth: 0.2, smoothMonotone: "x",
            symbol: (_: number, p: { dataIndex: number }) => p.dataIndex === last ? "circle" : "none",
            symbolSize: 9,
            itemStyle: { color: line, borderWidth: 2, borderColor: token("--card") },
            lineStyle: { color: line, width: 2.5 },
            areaStyle: {
              origin: "start",
              color: new graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: color.modifyAlpha(line, 0.28) },
                { offset: 1, color: color.modifyAlpha(line, 0.01) },
              ]),
            },
          },
          ...(strip ? [{
            type: "bar", name: msg("净变化"), xAxisIndex: 1, yAxisIndex: 1,
            barMaxWidth: 18, barWidth: "48%",
            data: points.map(p => ({
              value: p.net,
              itemStyle: {
                color: p.net >= 0 ? mint : rose, opacity: 0.78,
                borderRadius: p.net >= 0 ? [3, 3, 0, 0] : [0, 0, 3, 3],
              },
            })),
          }] : []),
        ],
      }, true);
    };

    let cursor = last;
    const show = () => {
      el.setAttribute("aria-valuenow", String(cursor));
      el.setAttribute("aria-valuetext", describe(cursor));
      chart.dispatchAction({ type: "showTip", seriesIndex: 0, dataIndex: cursor });
    };
    const hide = () => chart.dispatchAction({ type: "hideTip" });
    const move = (event: KeyboardEvent) => {
      if (event.key === "Escape") return hide();
      switch (event.key) {
        case "ArrowLeft":
        case "ArrowDown": cursor = Math.max(0, cursor - 1); break;
        case "ArrowRight":
        case "ArrowUp": cursor = Math.min(last, cursor + 1); break;
        case "Home": cursor = 0; break;
        case "End": cursor = last; break;
        default: return;
      }
      event.preventDefault();
      show();
    };
    el.addEventListener("focus", show);
    el.addEventListener("blur", hide);
    el.addEventListener("keydown", move);
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    motion.addEventListener("change", draw);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", draw);
      el.removeEventListener("focus", show);
      el.removeEventListener("blur", hide);
      el.removeEventListener("keydown", move);
      chart.dispose();
    };
  }, [describe, points, theme, last, locale]);

  return (
    <div className="lm-balance-plot" ref={ref} role="slider" tabIndex={0}
      aria-label={msg("钱包余额趋势，{0} 至 {1}", points[0].day, points[last].day)}
      aria-valuemin={0} aria-valuemax={last} aria-valuenow={last} aria-valuetext={describe(last)} />
  );
}

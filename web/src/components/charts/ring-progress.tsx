import { useEffect, useRef } from "react";
import { useResolvedTheme } from "@/lib/theme";
import { init, use as registerCharts } from "echarts/core";
import { PieChart } from "echarts/charts";
import { SVGRenderer } from "echarts/renderers";

import { getLocale } from "@/lib/i18n";
import { chartMotion } from "./theme";
import "./ring-progress.css";

registerCharts([PieChart, SVGRenderer]);

export default function RingProgress({
  value,
  target,
  label,
}: {
  value: number;
  target: number;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const theme = useResolvedTheme();
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const chart = init(element, undefined, { renderer: "svg" });
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const draw = () => {
      const styles = getComputedStyle(element);
      const primary = styles.getPropertyValue("--primary").trim() || "#006a62";
      const track = styles.getPropertyValue("--border").trim() || "#cdd2c6";
      const ratio = target > 0 ? Math.max(0, Math.min(value / target, 1)) : 0;
      chart.resize();
      chart.setOption(
        {
          ...chartMotion(styles),
          series: [
            {
              type: "pie",
              radius: ["70%", "86%"],
              center: ["50%", "50%"],
              silent: true,
              clockwise: true,
              startAngle: 90,
              label: { show: false },
              itemStyle: { borderWidth: 0 },
              data: [
                { value: ratio, itemStyle: { color: primary } },
                { value: 1 - ratio, itemStyle: { color: track } },
              ],
            },
          ],
        },
        true,
      );
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    motion.addEventListener("change", draw);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", draw);
      chart.dispose();
    };
  }, [target, value, theme]);
  return (
    <div
      className="ring-progress-shell"
      role="img"
      aria-label={`${label}: ${value} / ${target} PAP`}
    >
      <div ref={ref} className="ring-progress" aria-hidden="true" />
      <strong className="ring-progress-value">
        {value.toLocaleString(getLocale())}
      </strong>
    </div>
  );
}

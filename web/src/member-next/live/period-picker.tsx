import { useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { IconAction } from "@/components/ui/icon-action";
import { getLocale, msg } from "@/lib/i18n";
import {
  dayAfter,
  daysBack,
  earliestDay,
  validRange,
  type Interval,
} from "./period";

const asDate = (day: string) => new Date(day + "T12:00:00");
const monthOf = (day: string) => day.slice(0, 7);
const order = (a: string, b: string) =>
  a < b ? { from: a, until: b } : { from: b, until: a };

// The popover unmounts on dismissal, so unfinished edits never change the report.
export function PeriodPicker({
  value,
  today,
  presets,
  selected,
  apply,
}: {
  value: Interval;
  today: string;
  presets: number[];
  selected?: number;
  apply: (range: Interval) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [cursor, setCursor] = useState(value.until);
  const [hover, setHover] = useState("");
  const [editing, setEditing] = useState(false);
  const focusDay = useRef(false);
  const activeDay = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (focusDay.current) activeDay.current?.focus({ preventScroll: true });
    focusDay.current = false;
  }, [cursor]);

  const month = monthOf(cursor);
  const first = month + "-01";
  const monday = dayAfter(first, -((asDate(first).getDay() + 6) % 7));
  const nextMonth = dayAfter(first, 31).slice(0, 7) + "-01";
  const heading = asDate(first).toLocaleDateString(getLocale(), {
    year: "numeric",
    month: "long",
  });
  const weekday = new Intl.DateTimeFormat(getLocale(), {
    weekday: getLocale() === "en" ? "short" : "narrow",
  });
  const choosingEnd = !editing && !draft.until;
  const preview = choosingEnd ? order(draft.from, hover || cursor) : draft;
  const valid = validRange(draft, today);
  const choose = (day: string) => {
    if (choosingEnd) return apply(order(draft.from, day));
    setEditing(false);
    setHover("");
    setCursor(day);
    setDraft({ from: day, until: "" });
  };
  const move = (day: string, keyboard = false) => {
    if (day < earliestDay || day > today || day === cursor) return;
    setHover("");
    focusDay.current = keyboard;
    setCursor(day);
  };
  return (
    <>
      <div className="lm-period-presets">
        {presets.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={n === selected}
            onClick={() => apply(daysBack(n, today))}
          >
            {msg("近 {0} 天", n)}
          </button>
        ))}
      </div>
      <div className="lm-period-month">
        <IconAction
          label={msg("上个月")}
          variant="ghost"
          disabled={first <= earliestDay}
          onClick={() => move(dayAfter(first, -1))}
        >
          <ChevronLeft />
        </IconAction>
        <strong aria-live="polite">{heading}</strong>
        <IconAction
          label={msg("下个月")}
          variant="ghost"
          disabled={nextMonth > today}
          onClick={() => move(nextMonth)}
        >
          <ChevronRight />
        </IconAction>
      </div>
      <div
        className="lm-period-days"
        role="group"
        aria-label={msg("自定义时间")}
        onPointerLeave={() => setHover("")}
      >
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} aria-hidden>
            {weekday.format(asDate(dayAfter(monday, i)))}
          </span>
        ))}
        {Array.from({ length: 42 }, (_, i) => {
          const day = dayAfter(monday, i);
          const edge = day === preview.from || day === preview.until;
          const inside = day > preview.from && day < preview.until;
          return (
            <button
              type="button"
              key={day}
              aria-label={day}
              ref={day === cursor ? activeDay : undefined}
              tabIndex={day === cursor ? 0 : -1}
              disabled={day < earliestDay || day > today}
              aria-current={day === today ? "date" : undefined}
              aria-pressed={
                day === draft.from || (day > draft.from && day <= draft.until)
              }
              data-outside={monthOf(day) !== month || undefined}
              data-range={edge ? "edge" : inside ? "inside" : undefined}
              onPointerEnter={() => {
                if (choosingEnd && day <= today && day >= earliestDay)
                  setHover(day);
              }}
              onKeyDown={(event) => {
                const delta = {
                  ArrowLeft: -1,
                  ArrowRight: 1,
                  ArrowUp: -7,
                  ArrowDown: 7,
                }[event.key];
                if (!delta) return;
                event.preventDefault();
                move(dayAfter(day, delta), true);
              }}
              onClick={() => choose(day)}
            >
              {Number(day.slice(-2))}
            </button>
          );
        })}
      </div>
      <form
        className="lm-period-dates"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) apply(draft);
        }}
      >
        <div>
          {(["from", "until"] as const).map((key) => (
            <label key={key}>
              {key === "until" && <ArrowRight aria-hidden size={14} />}
              <input
                type="date"
                aria-label={key === "from" ? msg("开始日期") : msg("结束日期")}
                min={key === "from" ? earliestDay : draft.from || earliestDay}
                max={today}
                value={draft[key]}
                aria-invalid={editing && !valid}
                onChange={(event) => {
                  setEditing(true);
                  setDraft({ ...draft, [key]: event.target.value });
                }}
              />
            </label>
          ))}
        </div>
        <button type="submit" disabled={!valid}>
          {msg("应用")}
        </button>
        {editing && !valid && (
          <span role="alert">{msg("请选择有效日期范围")}</span>
        )}
      </form>
    </>
  );
}

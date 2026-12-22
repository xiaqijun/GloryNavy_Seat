import { Button } from "@/components/ui/button";
import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { IconAction } from "@/components/ui/icon-action";
import { getLocale, msg } from "@/lib/i18n";
import { dayAfter, earliestDay, validRange, type Interval } from "./period";
import { calendarTarget, mondayIndex, shiftMonth } from "./calendar";
import { focusItem } from "../keyboard";

const asDate = (day: string) => new Date(day + "T12:00:00");
const monthOf = (day: string) => day.slice(0, 7);
const order = (a: string, b: string) =>
  a < b ? { from: a, until: b } : { from: b, until: a };

// Leaving the calendar discards its draft, including when going back to presets.
export function PeriodPicker({
  value,
  today,
  back,
  apply,
}: {
  value: Interval;
  today: string;
  back: () => void;
  apply: (range: Interval) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [cursor, setCursor] = useState(value.until);
  const [hover, setHover] = useState("");
  const [editing, setEditing] = useState(false);
  const focusDay = useRef(false);
  const activeDay = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (focusDay.current) focusItem(activeDay.current);
    focusDay.current = false;
  }, [cursor]);

  const month = monthOf(cursor);
  const first = month + "-01";
  const monday = dayAfter(first, -mondayIndex(first));
  const nextMonth = dayAfter(first, 31).slice(0, 7) + "-01";
  const heading = asDate(first).toLocaleDateString(getLocale(), {
    year: "numeric",
    month: "long",
  });
  const weekday = new Intl.DateTimeFormat(getLocale(), {
    weekday: getLocale() === "en" ? "short" : "narrow",
  });
  const choosingEnd = !editing && !draft.until;
  const valid = validRange(draft, today);
  // An incomplete date input is the empty string, which sorts before every day.
  // Only preview a partial range while picking the second date on the calendar.
  const preview = choosingEnd
    ? order(draft.from, hover || cursor)
    : valid
      ? draft
      : null;
  const choose = (day: string) => {
    setEditing(false);
    setHover("");
    setCursor(day);
    setDraft(choosingEnd ? order(draft.from, day) : { from: day, until: "" });
  };
  const move = (day: string, keyboard = false) => {
    setHover("");
    if (day < earliestDay || day > today || day === cursor) return;
    focusDay.current = keyboard;
    setCursor(day);
  };
  const page = (by: number) => {
    const day = shiftMonth(cursor, by, today);
    // A disabled month control cannot keep focus at either boundary.
    move(day, monthOf(day) === monthOf(by < 0 ? earliestDay : today));
  };
  return (
    <>
      <div className="lm-period-heading">
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label={msg("返回")}
          onClick={back}
          autoFocus
        >
          <ArrowLeft size={16} aria-hidden />
        </Button>
        <strong>{msg("自定义时间")}</strong>
      </div>
      <div className="lm-period-month">
        <IconAction
          label={msg("上个月")}
          variant="ghost"
          disabled={first <= earliestDay}
          onClick={() => page(-1)}
        >
          <ChevronLeft />
        </IconAction>
        <strong aria-live="polite">{heading}</strong>
        <IconAction
          label={msg("下个月")}
          variant="ghost"
          disabled={nextMonth > today}
          onClick={() => page(1)}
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
          const edge = day === preview?.from || day === preview?.until;
          const inside = preview && day > preview.from && day < preview.until;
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
                choosingEnd
                  ? day === draft.from
                  : valid && day >= draft.from && day <= draft.until
              }
              data-outside={monthOf(day) !== month || undefined}
              data-range={edge ? "edge" : inside ? "inside" : undefined}
              onPointerEnter={() => {
                if (choosingEnd && day <= today && day >= earliestDay)
                  setHover(day);
              }}
              onKeyDown={(event) => {
                if (
                  event.defaultPrevented ||
                  event.altKey ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.nativeEvent.isComposing
                )
                  return;
                const next = calendarTarget(
                  day,
                  event.key,
                  event.shiftKey,
                  today,
                );
                if (!next) return;
                event.preventDefault();
                move(next, true);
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
                  const day = event.currentTarget.value;
                  setEditing(true);
                  setDraft({ ...draft, [key]: day });
                  if (validRange({ from: day, until: day }, today)) move(day);
                }}
              />
            </label>
          ))}
        </div>
        <Button type="submit" disabled={!valid}>
          {msg("应用")}
        </Button>
        {editing && !valid && (
          <span role="alert">{msg("请选择有效日期范围")}</span>
        )}
      </form>
    </>
  );
}

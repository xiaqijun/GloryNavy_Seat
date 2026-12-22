import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Popover } from "radix-ui";
import { getLocale, msg } from "@/lib/i18n";
import { moveFocus, plainKey } from "../keyboard";
import {
  daysBack,
  localDay,
  type Interval,
  type MoneyControls,
} from "./period";
import { PeriodPicker } from "./period-picker";
import "./period-picker.css";

export function PeriodControl({
  value,
  change,
  inlinePresets = false,
}: MoneyControls["period"] & { inlinePresets?: boolean }) {
  // Both views share one anchored, non-modal popover and one return focus target.
  const [panel, setPanel] = useState<"presets" | "calendar" | "back" | null>(
    null,
  );
  const [beside, setBeside] = useState(false);
  useEffect(() => {
    const shortDesktop = window.matchMedia(
      "(min-width: 1111px) and (max-height: 657px)",
    );
    const sync = () => setBeside(shortDesktop.matches);
    sync();
    shortDesktop.addEventListener("change", sync);
    return () => shortDesktop.removeEventListener("change", sync);
  }, []);
  const today = localDay(new Date());
  const presets = [7, 14, 30];
  const selected = presets.find(
    (n) => value.until === today && value.from === daysBack(n, today).from,
  );
  const apply = (next: Interval) => {
    setPanel(null);
    if (next.from !== value.from || next.until !== value.until) change(next);
  };
  const range = value.from + " – " + value.until;
  const currentYear = value.from.slice(0, 4) === today.slice(0, 4);
  const short = (day: string) =>
    new Date(day + "T12:00:00").toLocaleDateString(getLocale(), {
      month: "2-digit",
      day: "2-digit",
    });
  return (
    <div
      className={inlinePresets ? "lm-period-inline" : "lm-period"}
      role={inlinePresets ? "group" : undefined}
      aria-label={inlinePresets ? msg("统计周期") : undefined}
    >
      {inlinePresets &&
        presets.map((days) => (
          <button
            type="button"
            key={days}
            aria-pressed={selected === days}
            onClick={() => apply(daysBack(days, today))}
          >
            {msg("近 {0} 天", days)}
          </button>
        ))}
      <Popover.Root
        open={panel !== null}
        onOpenChange={(open) =>
          setPanel(open ? (inlinePresets ? "calendar" : "presets") : null)
        }
      >
        {inlinePresets ? (
          <Popover.Trigger
            type="button"
            aria-pressed={!selected}
            aria-description={range}
            title={range}
          >
            {msg("自定义")}
          </Popover.Trigger>
        ) : (
          <Popover.Trigger
            type="button"
            className="ui-select-trigger"
            data-custom={!selected || undefined}
            aria-label={msg("统计周期")}
            aria-description={range}
            title={range}
            onKeyDown={(event) => {
              if (
                plainKey(event) &&
                (event.key === "ArrowDown" || event.key === "ArrowUp")
              ) {
                event.preventDefault();
                setPanel("presets");
              }
            }}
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
        )}
        <Popover.Portal>
          <Popover.Content
            className={
              panel === "calendar"
                ? "mn-popup lm-period-picker"
                : "ui-select-content lm-period-menu"
            }
            aria-label={msg("统计周期")}
            side={beside ? "left" : "bottom"}
            align={beside ? "start" : "end"}
            sideOffset={4}
            collisionPadding={
              panel === "calendar"
                ? { top: 8, bottom: 8, left: 4, right: 4 }
                : 8
            }
          >
            {panel === "calendar" ? (
              <PeriodPicker
                value={value}
                today={today}
                back={() => setPanel(inlinePresets ? null : "back")}
                apply={apply}
              />
            ) : (
              <div
                className="ui-select-viewport lm-period-presets"
                onKeyDown={(event) =>
                  moveFocus(event, "button", "vertical", true)
                }
              >
                {[...presets, undefined].map((days) => (
                  <button
                    key={days ?? "custom"}
                    type="button"
                    className="ui-select-item"
                    autoFocus={
                      panel === "back" ? days === undefined : selected === days
                    }
                    aria-pressed={selected === days}
                    data-state={selected === days ? "checked" : undefined}
                    onClick={() =>
                      days ? apply(daysBack(days, today)) : setPanel("calendar")
                    }
                  >
                    {days ? msg("近 {0} 天", days) : msg("自定义")}
                  </button>
                ))}
              </div>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

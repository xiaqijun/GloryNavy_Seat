import { dayAfter, earliestDay, localDay } from "./period";

export function mondayIndex(day: string) {
  return (new Date(day + "T12:00:00").getDay() + 6) % 7;
}

// Anchor at the start of the target month before clamping the day. Directly
// adding a month to January 31 would otherwise skip February.
export function shiftMonth(day: string, months: number, today: string) {
  const date = new Date(day + "T12:00:00");
  const wanted = date.getDate();
  date.setMonth(date.getMonth() + months + 1, 0);
  date.setDate(Math.min(wanted, date.getDate()));
  return bound(localDay(date), today);
}

function bound(day: string, today: string) {
  return day < earliestDay ? earliestDay : day > today ? today : day;
}

export function calendarTarget(
  day: string,
  key: string,
  shift: boolean,
  today: string,
) {
  if (key === "PageUp" || key === "PageDown")
    return shiftMonth(
      day,
      (key === "PageUp" ? -1 : 1) * (shift ? 12 : 1),
      today,
    );
  if (shift) return;
  let delta: number;
  switch (key) {
    case "ArrowLeft":
      delta = -1;
      break;
    case "ArrowRight":
      delta = 1;
      break;
    case "ArrowUp":
      delta = -7;
      break;
    case "ArrowDown":
      delta = 7;
      break;
    case "Home":
      delta = -mondayIndex(day);
      break;
    case "End":
      delta = 6 - mondayIndex(day);
      break;
    default:
      return;
  }
  return bound(dayAfter(day, delta), today);
}

import { getLocale, msg } from "@/lib/i18n";
import { whole, type Report } from "./ledger";

// The trend runs left to right. The table starts with the latest day
// and always compares all four measures without changing chart mode.
export function DailyComparison({ points }: { points: Report["points"] }) {
  const title = msg("每日明细") + " · ISK";
  const showYear =
    points[0]?.day.slice(0, 4) !== points.at(-1)?.day.slice(0, 4);
  const date = new Intl.DateTimeFormat(getLocale(), {
    year: showYear ? "numeric" : undefined,
    month: "2-digit",
    day: "2-digit",
  });
  const columns = ["income", "expense", "net", "balance"] as const;
  return (
    <div className="lm-chart-table">
      <div
        className="lm-daily-scroll"
        tabIndex={0}
        role="region"
        aria-label={title}
      >
        <table aria-label={title}>
          <thead>
            <tr>
              <th scope="col">{msg("日期")}</th>
              <th scope="col">{msg("收入")}</th>
              <th scope="col">{msg("支出")}</th>
              <th scope="col">{msg("净收入")}</th>
              <th scope="col">{msg("余额")}</th>
            </tr>
          </thead>
          <tbody>
            {points
              .slice()
              .reverse()
              .map(({ day, exact }) => (
                <tr key={day}>
                  <th scope="row">
                    <time dateTime={day} title={day}>
                      {date.format(new Date(day + "T12:00:00"))}
                    </time>
                  </th>
                  {columns.map((c) => (
                    <td key={c} data-series={c}>
                      <b>{whole(exact[c])}</b>
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

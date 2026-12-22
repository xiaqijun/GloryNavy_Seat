import { getLocale, msg } from "@/lib/i18n";

type Point = { label: string; value: number; unit?: string };

// Use the same zero line for positive and negative values, including mixed LP offers.
export function Distribution({
  title,
  points,
  headingUnit,
}: {
  title: string;
  points: Point[];
  headingUnit?: string;
}) {
  const data = points.filter((p) => Number.isFinite(p.value));
  const high = Math.max(0, ...data.map((p) => p.value));
  const low = Math.min(0, ...data.map((p) => p.value));
  const span = high - low || 1;
  const format = new Intl.NumberFormat(getLocale(), {
    maximumFractionDigits: 2,
  });
  return (
    <section className="mn-card mt-distribution" aria-label={title}>
      <h2>
        {headingUnit ? (
          <>
            <span>{title}</span>
            <small>{headingUnit}</small>
          </>
        ) : (
          title
        )}
      </h2>
      {!data.length ? (
        <p>{msg("暂无数据")}</p>
      ) : (
        <ol>
          {data.map(({ label, value, unit }, i) => {
            const amount = format.format(value) + (unit ? " " + unit : "");
            const caption =
              headingUnit && !unit ? amount + " " + headingUnit : amount;
            return (
              <li key={i} title={label + " · " + caption}>
                <b>{amount}</b>
                <div aria-hidden="true">
                  <i style={{ bottom: (-low / span) * 100 + "%" }} />
                  <span
                    data-negative={value < 0}
                    style={{
                      height: (Math.abs(value) / span) * 100 + "%",
                      bottom: ((Math.min(0, value) - low) / span) * 100 + "%",
                    }}
                  />
                </div>
                <small>{label}</small>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

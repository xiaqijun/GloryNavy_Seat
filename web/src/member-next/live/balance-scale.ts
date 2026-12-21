// Increase precision for small movements on large balances. All ticks share a unit.
export function balanceScale(values: number[], rows: number) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low;
  const size = Math.max(Math.abs(low), Math.abs(high));
  const unit = size >= 1e12 ? "T" : size >= 1e9 ? "B" : size >= 1e6 ? "M" : "";
  const divisor = { T: 1e12, B: 1e9, M: 1e6, "": 1 }[unit];
  const digits = span
    ? Math.max(0, Math.ceil(Math.log10(divisor / Math.max(1, span / (rows * 2)))))
    : 2;
  const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: digits });
  const format = (value: number) => number.format(value / divisor) + unit;
  // A flat balance has only one meaningful tick, including for a one-day selection.
  if (!span) {
    const pad = Math.max(1, Math.ceil(size * 0.01));
    return {
      axis: { min: low - pad, max: high + pad, interval: pad },
      format: (value: number) => value === low ? format(value) : "",
    };
  }
  return {
    axis: { scale: true, minInterval: 1, splitNumber: rows },
    format,
  };
}

import type { AssetChoice, CollateralQuote } from "./api";
import { parseSecurityAmount } from "./security-format";

// Allocation 0 is reserved for the API's automatic amount. The user's draft
// must parse to a positive amount even when the previous quote was automatic.
export function collateralSelection(
  choices: AssetChoice[],
  selected: Record<string, string>,
  draft: string | null,
  remaining: number,
) {
  const picked = choices.filter((asset) =>
    Object.hasOwn(selected, asset.item_id),
  );
  const location = picked[0]?.location_id;
  const changed =
    picked.length !== Object.keys(selected).length ||
    picked.some(
      (asset) =>
        asset.location_id !== location ||
        (asset.items.length > 1 && selected[asset.item_id] !== asset.quantity),
    );
  const allocation = draft === null ? 0 : parseSecurityAmount(draft);
  const invalidAmount = allocation === null || allocation > remaining;
  const invalidQuantity = new Set<string>();
  for (const asset of picked) {
    const raw = selected[asset.item_id];
    const quantity = Number(raw);
    // Go decodes quantities as decimal integer strings, not 1e3 or 1.0.
    if (
      !/^[1-9]\d*$/.test(raw) ||
      !Number.isSafeInteger(quantity) ||
      quantity > Number(asset.available)
    ) {
      invalidQuantity.add(asset.item_id);
    }
  }
  const valid =
    picked.length > 0 && !changed && !invalidAmount && !invalidQuantity.size;
  return {
    picked,
    location,
    allocation,
    invalidAmount,
    invalidQuantity,
    changed,
    valid,
  };
}

export function quoteCoversSelection(
  quote: CollateralQuote,
  allocation: number,
) {
  const target = allocation || quote.required_minor;
  return (
    quote.can_submit &&
    quote.security.credit_ready &&
    !quote.security.legacy_pending &&
    target > 0 &&
    quote.target_minor === target &&
    quote.shortfall_minor === 0 &&
    quote.covered_minor >= target
  );
}

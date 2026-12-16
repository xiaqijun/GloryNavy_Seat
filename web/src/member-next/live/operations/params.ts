import { useSearchParams } from "react-router-dom";
export function useBusinessParams() {
  const [params, set] = useSearchParams();
  function patch(changes: Record<string, string>, replace = false) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes))
      if (v) next.set(k, v);
      else next.delete(k);
    set(next, { replace });
  }
  return { params, patch };
}

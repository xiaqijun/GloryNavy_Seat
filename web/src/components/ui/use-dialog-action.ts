import { useRef, useState } from "react";

// Also guard the gap before the mutation's pending state reaches React.
export function useDialogAction(busy: boolean) {
  const locked = useRef(false);
  const [pending, setPending] = useState(false);
  async function run(action: () => unknown) {
    if (busy || locked.current) return;
    locked.current = true;
    try {
      const result = action();
      if (result instanceof Promise) setPending(true);
      await result;
    } finally {
      locked.current = false;
      setPending(false);
    }
  }
  return { busy: busy || pending, run };
}

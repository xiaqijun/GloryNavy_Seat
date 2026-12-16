import { useEffect, useState } from "react";
export function useCompact() {
  const [media] = useState(() => window.matchMedia("(max-width: 1099px)"));
  const [compact, setCompact] = useState(media.matches);
  useEffect(() => {
    const update = () => setCompact(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, [media]);
  return compact;
}

export function useMinute() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

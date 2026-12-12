import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { msg } from "@/lib/i18n";
import { drawEmblem } from "./emblem-projection";
import "./emblem-hologram.css";

const secondsPerRevolution = 12;
const wrap = (degrees: number) => ((degrees % 360) + 360) % 360;

export function EmblemHologram() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(true);
  const [angle, setAngle] = useState(16);
  const drag = useRef<{ id: number; x: number; start: number } | null>(null);
  const pose = useRef({ time: 0, degrees: 16 });

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      if (motion.matches) setAngle(wrap(Math.round(pose.current.degrees)));
      setPaused(motion.matches);
    };
    update();
    motion.addEventListener("change", update);
    return () => motion.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    const model = pose.current;
    let visible = false, frame = 0, last = 0;
    const paint = () => {
      if (!paused) element.setAttribute("aria-valuenow", String(wrap(Math.round(model.degrees))));
      drawEmblem(ctx, model.time, model.degrees * Math.PI / 180);
    };
    const tick = (now: number) => {
      if (now - last >= 1000 / 30 - 1) {
        const dt = last ? (now - last) / 1000 : 0;
        last = now;
        model.time += dt;
        model.degrees = wrap(model.degrees + dt * 360 / secondsPerRevolution);
        paint();
      }
      frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      last = 0;
      if (!paused && visible && !document.hidden) frame = requestAnimationFrame(tick);
    };
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (!width || !height) return;
      const scale = Math.min(devicePixelRatio || 1, 2, 1100 / Math.max(width, height));
      element.width = Math.round(width * scale);
      element.height = Math.round(height * scale);
      paint();
      setReady(true);
    };
    const size = new ResizeObserver(resize);
    const view = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    size.observe(element);
    view.observe(element);
    document.addEventListener("visibilitychange", sync);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      view.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [paused]);

  function turn(degrees: number) {
    const next = wrap(Math.round(degrees));
    pose.current.degrees = next;
    setAngle(next);
    setPaused(true);
    const ctx = canvas.current?.getContext("2d");
    if (ctx) drawEmblem(ctx, pose.current.time, next * Math.PI / 180);
  }

  const toggleLabel = paused ? msg("播放全息投影") : msg("暂停全息投影");
  return (
    <div className="gnv-hologram" data-ready={ready} data-paused={paused}>
      {!ready && <img src="/images/glory-navy-logo.png" alt={msg("荣耀海军军团徽标")} />}
      <canvas
        ref={canvas}
        role="slider"
        aria-hidden={!ready}
        tabIndex={ready ? 0 : -1}
        aria-label={msg("旋转荣耀海军全息徽标")}
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={angle}
        aria-valuetext={paused ? angle + "°" : msg("自动旋转")}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, x: event.clientX, start: pose.current.degrees };
        }}
        onPointerMove={(event) => {
          const active = drag.current;
          if (!active || active.id !== event.pointerId || !event.currentTarget.hasPointerCapture(active.id)) return;
          const dx = event.clientX - active.x;
          if (Math.abs(dx) > 2 || paused) turn(active.start + dx * 360 / event.currentTarget.clientWidth);
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={(event) => {
          const degrees = pose.current.degrees;
          const keys: Record<string, number> = {
            ArrowLeft: degrees - 5, ArrowRight: degrees + 5,
            ArrowDown: degrees - 5, ArrowUp: degrees + 5,
            PageUp: degrees + 90, PageDown: degrees - 90,
            Home: 0, End: 359, Enter: 0,
          };
          if (!Object.hasOwn(keys, event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          turn(keys[event.key]);
        }}
      />
      {ready && (
        <button type="button" aria-label={toggleLabel} title={toggleLabel}
          onClick={() => paused ? setPaused(false) : turn(pose.current.degrees)}>
          {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}

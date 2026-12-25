import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, Check, Copy, Compass } from "lucide-react";
import { LanguageSwitch } from "@/components/language-switch";
import { ThemeSwitch } from "@/components/theme-switch";
import { useSession } from "@/modules/identity";
import { EveSignInButton } from "@/modules/eve/login-components";
import { useLoginError } from "@/modules/eve/use-login-error";
import { getLocale, msg } from "@/lib/i18n";
import { publicPath, publicRoute } from "@/lib/public-paths";
import { EmblemHologram } from "./emblem-hologram";
import { LandingRecord, useLandingActivity } from "./landing-record";
import { LandingSkies } from "./landing-skies";
import {
  PublicStrength,
  FleetChapters,
  JoiningSteps,
} from "./landing-sections";
import "./landing.css";
import "./landing-introduction.css";
import "./landing-editorial.css";

const landingSections = [
  { id: "home", label: "首页" },
  { id: "strength", label: "军团介绍" },
  { id: "fleet", label: "军团活动" },
  { id: "support", label: "成员保障" },
  { id: "join", label: "加入我们" },
] as const;

export default function LandingPage() {
  const root = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState("home");
  const readings = useLandingActivity();
  const session = useSession();
  const loginError = useLoginError();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const activeIndex = landingSections.findIndex(
    ({ id }) => id === activeSection,
  );

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const sections = Array.from(
      element.querySelectorAll<HTMLElement>(".landing-page"),
    );
    const header = element.querySelector<HTMLElement>(".landing-topbar")!;
    const html = document.documentElement;
    // A reload can replace the Chinese prerender with taller English
    // chapters. Pixel restoration would override the shared anchor.
    const previousRestoration = history.scrollRestoration;
    history.scrollRestoration = "manual";
    const previousHeight = html.style.getPropertyValue(
      "--landing-header-height",
    );
    let frame = 0;
    let shareTimer = 0;
    let shareFrame = 0;
    let initialStep: { from: number; target: number } | undefined;
    let retryAlignmentFrom: number | undefined;
    const supportsScrollEnd = 'onscrollend' in document;
    let manualScroll = false;
    let layoutFrame = 0;
    let headerHeight = 0;
    let positions: { id: string; top: number; height: number }[] = [];
    let viewportHeight = 0;
    // Within a long chapter keep the reading position. At its start always
    // align the title with the current header, even after a breakpoint change.
    let readOffset = 0;
    let readingY = window.scrollY;
    const scrollRange = (height: number) =>
      Math.max(0, height - (viewportHeight - headerHeight));
    let active = "";
    let destination: string | undefined;
    let navigationFrame = 0;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const selectSection = (current: string) => {
      if (current === active) return;
      active = current;
      for (const section of sections)
        section.dataset.active = String(section.id === current);
      setActiveSection(current);
    };
    const update = () => {
      frame = 0;
      if (destination || layoutFrame || !positions.length) return;
      const boundary =
        window.scrollY +
        headerHeight +
        (window.innerHeight - headerHeight) * 0.4;
      let current = positions[0];
      for (const position of positions) {
        if (position.top <= boundary) current = position;
      }
      readingY = window.scrollY;
      const distance = readingY + headerHeight - current.top;
      const range = scrollRange(current.height);
      readOffset = range > 1 ? Math.min(1, Math.max(0, distance / range)) : 0;
      selectSection(current.id);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    // A gesture can span long pauses between paints. Don't time out the
    // intent before its first scroll. Focus and layout restoration are not
    // gestures, and explicit links still push their own history entries.
    const stopSharing = () => {
      window.clearTimeout(shareTimer);
      cancelAnimationFrame(shareFrame);
      initialStep = undefined;
      retryAlignmentFrom = undefined;
      manualScroll = false;
    };
    const syncShareLink = () => {
      if (!manualScroll || destination) return;
      // WebKit can finish scrolling while a resize measurement is queued.
      // Keep the gesture until update() can use the latest chapter positions.
      if (layoutFrame) {
        cancelAnimationFrame(shareFrame);
        shareFrame = requestAnimationFrame(syncShareLink);
        return;
      }
      // WebKit can restore the initial fragment between PageDown and
      // scrollend. Only repeat a step that was reset to its starting point.
      if (initialStep && window.scrollY === initialStep.from)
        window.scrollTo({ top: initialStep.target, behavior: "instant" });
      stopSharing();
      // scrollend may arrive before the frame scheduled by the last scroll.
      cancelAnimationFrame(frame);
      update();
      const hash = "#" + active;
      if (!element.isConnected || publicRoute(location.pathname)?.page !== "home" || location.hash === hash) return;
      if (active === "home" && (!location.hash || location.hash === "#main")) return;
      if (location.hash && location.hash !== "#main" &&
        !sections.some(({ id }) => "#" + id === location.hash)) return;
      void navigate({ search: location.search, hash }, { replace: true, preventScrollReset: true });
    };
    const onScroll = () => {
      schedule();
      if (manualScroll && !supportsScrollEnd) {
        window.clearTimeout(shareTimer);
        shareTimer = window.setTimeout(syncShareLink, 300);
      }
    };
    const interruptNavigation = () => {
      if (!destination) return;
      cancelAnimationFrame(navigationFrame);
      destination = undefined;
      delete element.dataset.chapterScrolling;
      schedule();
    };
    const beginManualScroll = () => {
      interruptNavigation();
      stopSharing();
      manualScroll = true;
    };
    const interruptOnScrollKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape" && destination) {
        beginManualScroll();
        syncShareLink();
      }
      if (
        (event.key === "PageDown" || event.key === "PageUp") &&
        !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        (event.target === document.body || event.target === html ||
          (event.target instanceof HTMLElement && sections.includes(event.target))) &&
        getComputedStyle(html).scrollSnapType === "none"
      ) {
        // On narrow screens a native page step can skip several chapters.
        // Keep tall chapters readable and leave focused controls in charge of their keys.
        event.preventDefault();
        beginManualScroll();
        const step = Math.max(1, window.innerHeight - headerHeight);
        const top = event.key === "PageDown" ? step : -step;
        const from = window.scrollY;
        window.scrollBy({
          top,
          behavior: reducedMotion.matches ? "instant" : "smooth",
        });
        if (document.readyState !== "complete" && location.hash && window.scrollY !== from) {
          initialStep = { from, target: window.scrollY };
          shareFrame = requestAnimationFrame(syncShareLink);
        }
        return;
      }
      if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key))
        beginManualScroll();
    };
    const interruptOnScrollbar = (event: PointerEvent) => {
      if (event.target === html) beginManualScroll();
      else stopSharing();
    };
    const chooseChapter = (event: MouseEvent) => {
      stopSharing();
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.defaultPrevented) return;
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href^='#']") : null;
      const section = sections.find(section => section.id === anchor?.hash.slice(1));
      if (!anchor || !section) return;
      event.preventDefault();
      cancelAnimationFrame(navigationFrame);
      if (location.hash !== anchor.hash)
        void navigate({ search: location.search, hash: anchor.hash }, { preventScrollReset: true });
      destination = section.id;
      selectSection(section.id);
      element.dataset.chapterScrolling = "true";
      const startY = window.scrollY;
      const targetY = () => Math.max(0, positions.find(position => position.id === section.id)!.top - headerHeight);
      const distance = Math.abs(targetY() - startY);
      const duration = Math.min(540, 240 + distance * 0.12);
      let previousFrame = performance.now();
      let elapsed = 0;
      const move = (now: number) => {
        // A slow paint should not skip a chapter before input can interrupt.
        elapsed += Math.max(0, Math.min(32, now - previousFrame));
        previousFrame = now;
        const t = reducedMotion.matches || distance < 2 ? 1 : Math.min(1, elapsed / duration);
        const progress = t * t * (3 - 2 * t);
        window.scrollTo({ top: startY + (targetY() - startY) * progress, behavior: "instant" });
        if (t < 1) {
          navigationFrame = requestAnimationFrame(move);
          return;
        }
        interruptNavigation();
        readOffset = 0;
        if (document.activeElement === anchor) {
          section.tabIndex = -1;
          section.focus({ preventScroll: true });
        }
      };
      move(previousFrame);
    };
    // Measure only when layout changes, not on every scroll frame.
    const measure = () => {
      layoutFrame = 0;
      const retry = retryAlignmentFrom === window.scrollY;
      retryAlignmentFrom = undefined;
      const previous = positions.find(position => position.id === active);
      const oldHeader = headerHeight;
      const oldViewport = viewportHeight;
      viewportHeight = window.innerHeight;
      const nextHeight = header.getBoundingClientRect().height;
      if (nextHeight !== headerHeight) {
        headerHeight = nextHeight;
        html.style.setProperty("--landing-header-height", `${headerHeight}px`);
      }
      positions = sections.map((section) => {
        const {top, height} = section.getBoundingClientRect();
        return { id: section.id, top: top + window.scrollY, height };
      });
      const current = positions.find(position => position.id === active);
      // A native jump can land on another section between resize and this
      // frame. Don't undo that input when restoring the old reading position.
      const jumped = Math.abs(window.scrollY - readingY) > 1 && positions.some(
        ({ id, top }) => id !== active && Math.abs(top - headerHeight - window.scrollY) < 1,
      );
      if (!destination && !jumped && previous && current &&
          (retry || oldHeader !== headerHeight || previous.top !== current.top ||
           previous.height !== current.height || oldViewport !== viewportHeight)) {
        const target = current.top - headerHeight + readOffset * scrollRange(current.height);
        const from = window.scrollY;
        if (Math.abs(from - target) > 1) {
          window.scrollTo({ top: target, behavior: "instant" });
          // WebKit can ignore a move between a breakpoint change and its
          // resize event. Keep the reading offset for one more layout frame.
          if (!retry && oldHeader !== headerHeight && window.scrollY === from) {
            retryAlignmentFrom = from;
            layoutFrame = requestAnimationFrame(measure);
          }
        }
      }
      schedule();
    };
    const scheduleMeasure = () => {
      if (!layoutFrame) layoutFrame = requestAnimationFrame(measure);
    };
    const followHash = () => {
      interruptNavigation();
      stopSharing();
      // Keep old links after merging history and strength into one page.
      const id =
        location.hash === "#about" ? "strength" : location.hash.slice(1);
      if (location.hash === "#about")
        history.replaceState(
          history.state,
          "",
          `${location.pathname}${location.search}#strength`,
        );
      if (id && sections.some((section) => section.id === id)) {
        readOffset = 0;
        selectSection(id);
        element
          .querySelector<HTMLElement>(`#${id}`)
          ?.scrollIntoView({ behavior: "instant", block: "start" });
      }
      schedule();
    };
    // This page is lazy-loaded; the initial hash can precede its DOM.
    measure();
    let initialFrame = 0;
    const restoreAnchor = () => {
      cancelAnimationFrame(initialFrame);
      initialFrame = requestAnimationFrame(() => {
        if (!manualScroll && !destination && location.hash) followHash();
      });
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) restoreAnchor();
    };
    restoreAnchor();
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("scrollend", syncShareLink);
    window.addEventListener("resize", scheduleMeasure);
    element.addEventListener("click", chooseChapter);
    window.addEventListener("popstate", interruptNavigation);
    window.addEventListener("hashchange", followHash);
    window.addEventListener("wheel", beginManualScroll, { passive: true });
    window.addEventListener("touchmove", beginManualScroll, { passive: true });
    window.addEventListener("pointerdown", interruptOnScrollbar, { passive: true });
    window.addEventListener("keydown", interruptOnScrollKey);
    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(header);
    sections.forEach((section) => observer.observe(section));
    return () => {
      history.scrollRestoration = previousRestoration;
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("scrollend", syncShareLink);
      stopSharing();
      window.removeEventListener("resize", scheduleMeasure);
      element.removeEventListener("click", chooseChapter);
      window.removeEventListener("popstate", interruptNavigation);
      window.removeEventListener("hashchange", followHash);
      window.removeEventListener("wheel", beginManualScroll);
      window.removeEventListener("touchmove", beginManualScroll);
      window.removeEventListener("pointerdown", interruptOnScrollbar);
      window.removeEventListener("keydown", interruptOnScrollKey);
      observer.disconnect();
      cancelAnimationFrame(navigationFrame);
      delete element.dataset.chapterScrolling;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(layoutFrame);
      cancelAnimationFrame(initialFrame);
      if (previousHeight)
        html.style.setProperty("--landing-header-height", previousHeight);
      else html.style.removeProperty("--landing-header-height");
    };
  }, [navigate]);

  async function copyRecruitmentGroup() {
    try {
      await navigator.clipboard.writeText("674743797");
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <div className="public-home" data-chapter={activeSection} ref={root}>
      <LandingSkies chapter={activeSection} />
      <a className="skip-link" href="#main">
        {msg("跳转到主要内容")}
      </a>
      <div className="landing-topbar">
        <header className="landing-header landing-width">
          <a
            href="#home"
            className="landing-brand"
            aria-label={msg("GloryNavy 首页")}
            aria-current={activeSection === "home" ? "location" : undefined}
          >
            <img
              src="/images/glory-navy-logo.png"
              alt={msg("荣耀海军军团徽标")}
              aria-hidden="true"
              width="42"
              height="42"
            />
            <span lang="en">Glory Navy</span>
          </a>
          <nav className="landing-nav" aria-label={msg("军团介绍导航")}>
            {landingSections.map(({ id, label }) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={activeSection === id ? "location" : undefined}
              >
                {msg(label)}
              </a>
            ))}
          </nav>
          <div className="landing-account">
            <ThemeSwitch />
            <LanguageSwitch />
            <a
              className="landing-static"
              href={publicPath("home", getLocale() === "en" ? "zh-CN" : "en")}
              lang={getLocale() === "en" ? "zh-CN" : "en"}
            >
              {getLocale() === "en" ? "中文" : "EN"}
            </a>
            {session.data?.session ? (
              <Link className="landing-login" to="/workspace">
                {msg("进入工作台")}
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            ) : (
              <EveSignInButton compact />
            )}
          </div>
        </header>
      </div>
      <main id="main" tabIndex={-1}>
        <section
          id="home"
          className="landing-page landing-hero"
          aria-labelledby="landing-title"
        >
          {loginError && (
            <div className="landing-width landing-error-wrap">
              <p className="landing-login-error" role="alert">
                {loginError}
              </p>
            </div>
          )}
          <div className="landing-hero-body landing-width landing-page-content">
            <div className="landing-hero-copy">
              <p className="landing-kicker" lang="en">
                EVE Online <span aria-hidden="true">/</span> Tranquility
              </p>
              <h1 id="landing-title">{msg("荣耀海军")}</h1>
              <p className="landing-tagline">
                {msg("从晨曦到宁静，为战斗而集结。")}
              </p>
              <p className="landing-positioning">
                {msg("00 主权战、舰队 PVP 与工业生产，欢迎新老舰长。")}
              </p>
              <div className="landing-hero-actions">
                <a className="landing-primary" href="#join">
                  {msg("加入我们")}
                  <ArrowRight size={18} aria-hidden="true" />
                </a>
                <a className="landing-secondary" href="#strength">
                  <Compass size={18} aria-hidden="true" />
                  {msg("探索军团")}
                </a>
              </div>
            </div>
            <EmblemHologram />
          </div>
          <div className="landing-width landing-telemetry">
            <PublicStrength {...readings} />
          </div>
        </section>
        <section
          id="strength"
          className="landing-page landing-introduction"
          aria-labelledby="strength-title"
        >
          <div className="landing-width landing-page-content">
            <figure className="landing-history-plate">
              <img src="/images/home-machariel.png" alt={msg("马克瑞级")} loading="lazy" />
              <figcaption>
                <strong>80+</strong>
                <span>{msg("晨曦服 · 单军团「小马队」")}</span>
              </figcaption>
            </figure>
            <div className="landing-introduction-grid">
              <div className="landing-introduction-heading">
                <span className="landing-kicker" aria-hidden="true">Corporation history</span>
                <h2 id="strength-title">{msg("从晨曦到宁静")}</h2>
                <p className="landing-motto">{msg("欢迎，这里是荣耀海军（Glory Navy）。")}</p>
              </div>
              <dl className="landing-history">
                <div>
                  <dt>2016</dt>
                  <dd><strong>{msg("晨曦启航")}</strong>{msg("荣耀海军成立于晨曦服，投身 00 主权争夺战。我们曾以单军团之力，集结一支 80 多人的「小马队」。")}</dd>
                </div>
                <div>
                  <dt>2021.08</dt>
                  <dd><strong>{msg("宁静重建")}</strong>{msg("一群老战友在宁静服重建荣耀海军。我们专注小而精的 00 PVP，老玩家带队实战，工业团队保障后勤。")}</dd>
                </div>
                <LandingRecord {...readings} />
              </dl>
            </div>
          </div>
        </section>
        <FleetChapters />
        <FleetChapters variant="support" />
        <section
          id="join"
          className="landing-page landing-join"
          aria-labelledby="join-title"
        >
          <div className="landing-rally" aria-hidden="true">
            <img src="/images/home-avatar.png" loading="lazy" alt={msg("EVE Online 神使级泰坦")} />
            {[1, 2, 3].map((position) => (
              <img key={position} src="/images/home-machariel.png" loading="lazy" alt={msg("为神使级泰坦护航的马克瑞级战列舰")} />
            ))}
          </div>
          <div className="landing-width landing-page-content">
            <div className="landing-join-inner">
              <div>
                <span className="landing-kicker" aria-hidden="true">Recruitment</span>
                <h2 id="join-title">{msg("加入荣耀海军")}</h2>
                <p>{msg("我们欢迎五湖四海的新老朋友加入。")}</p>
              </div>
              <div className="landing-join-action">
                <div className="landing-group-number">
                  <span>{msg("QQ 招募群")}</span>
                  <strong>674743797</strong>
                </div>
                <div className="landing-contact-buttons">
                  <button
                    className="landing-primary"
                    onClick={() => void copyRecruitmentGroup()}
                  >
                    {copyState === "copied" ? (
                      <Check size={18} aria-hidden="true" />
                    ) : (
                      <Copy size={18} aria-hidden="true" />
                    )}
                    {copyState === "copied"
                      ? msg("已复制群号")
                      : msg("复制 QQ 群号")}
                  </button>
                  <a
                    className="landing-community"
                    href="https://kook.vip/h9CYhU"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {msg("加入 KOOK 社区")}
                    <ArrowUpRight size={18} aria-hidden="true" />
                  </a>
                </div>
                <span
                  className={`landing-copy-status${copyState === "failed" ? "" : " sr-only"}`}
                  role="status"
                >
                  {copyState === "failed"
                    ? msg("复制失败，请手动复制：674743797")
                    : copyState === "copied"
                      ? msg("已复制群号")
                      : ""}
                </span>
              </div>
              <JoiningSteps />
            </div>
            <section
              className="landing-requirements"
              aria-labelledby="requirements-title"
            >
              <h3 id="requirements-title">{msg("入团要求")}</h3>
              <ul>
                <li>{msg("心智成熟、诚实守信，与军团成员友善相处。")}</li>
                <li>{msg("热爱 PVP，愿意积极参与战斗，不畏惧 00 和舰船损失。")}</li>
                <li>{msg("上线保持 Mumble 语音协作；现实不便时除外。")}</li>
                <li>
                  {msg("尊重队友和对手，不辱骂、不嘲讽，用战绩证明实力。")}
                </li>
                <li>
                  {msg(
                    "禁止脚本、外挂，以及通过非官方渠道购买 ISK、PLEX、技能点等物品。",
                  )}
                </li>
              </ul>
            </section>
            <footer className="landing-footer">
              <span>Glory Navy</span>
              <a href={publicPath("recruitment", getLocale())}>{msg("入团指南")}</a>
              <a href={publicPath("fleet-activity", getLocale())}>{msg("舰队战绩")}</a>
              <p>
                {msg("EVE Online 玩家军团网站。EVE Online 及官方舰船素材归 CCP 所有。")}
              </p>
            </footer>
          </div>
        </section>
      </main>
      <nav className="landing-pager" aria-label={msg("首页翻页")}>
        {activeIndex > 0 && (
          <a
            href={`#${landingSections[activeIndex - 1].id}`}
            aria-label={msg("上一屏")}
          >
            <ArrowUp size={17} aria-hidden="true" />
          </a>
        )}
        <span
          className="landing-page-number"
          aria-label={msg(
            "当前章节：{0}",
            msg(landingSections[activeIndex].label),
          )}
        >
          {String(activeIndex + 1).padStart(2, "0")}
          <span className="landing-progress" aria-hidden="true">
            {landingSections.map(({ id }, index) => (
              <i key={id} data-current={index === activeIndex} />
            ))}
          </span>
          <span aria-hidden="true">05</span>
        </span>
        {activeIndex < landingSections.length - 1 && (
          <a
            href={`#${landingSections[activeIndex + 1].id}`}
            aria-label={msg("下一屏")}
          >
            <ArrowDown size={17} aria-hidden="true" />
          </a>
        )}
      </nav>
    </div>
  );
}

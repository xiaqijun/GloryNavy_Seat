import {
  useEffect,
  useState,
  useRef,
  type FocusEvent,
  type ReactNode,
} from "react";
import { Link, useLocation } from "react-router-dom";
import { DropdownMenu as Menu } from "radix-ui";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Grid2X2,
  Languages,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  UserRound,
} from "lucide-react";
import { msg, changeLocale, getLocale } from "@/lib/i18n";
import { setThemePreference, useThemePreference } from "@/lib/theme";
import type { MemberNavigation, MemberPage } from "./navigation";
import { SearchBox, StateBlock } from "./ui";
import { available, focusItem, moveFocus, plainKey } from "./keyboard";

const themes = [
  { id: "system", name: msg("跟随系统"), icon: Monitor },
  { id: "light", name: msg("浅色"), icon: Sun },
  { id: "dark", name: msg("暗色"), icon: Moon },
];
function Appearance() {
  const theme = useThemePreference();
  const Icon = themes.find((t) => t.id === theme)?.icon ?? Monitor;
  return (
    <Menu.Root>
      <Menu.Trigger
        className="mn-icon"
        title={msg("外观")}
        aria-label={msg("外观")}
      >
        <Icon />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={6} className="mn-popup">
          <Menu.RadioGroup value={theme} onValueChange={setThemePreference}>
            {themes.map((t) => (
              <Menu.RadioItem key={t.id} value={t.id}>
                <t.icon />
                {t.name}
                <Menu.ItemIndicator>
                  <Check />
                </Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

function Sidebar({
  nav,
  path,
  badge,
}: {
  nav: MemberNavigation;
  path: string;
  badge?: number;
}) {
  const selected = (p: MemberPage) =>
    path === p.path || path === nav.destination(p);
  const current = nav.sections.find((g) => g.items.some(selected));
  const [open, setOpen] = useState<string | undefined>(current?.id);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const area = scroll.current;
    if (!area || !open) return;
    const group = area.querySelector<HTMLElement>(
      '[aria-expanded="true"]',
    )?.parentElement;
    if (!group) return;
    const target =
      group.offsetHeight > area.clientHeight
        ? (group.querySelector("[aria-current]") ?? group)
        : group;
    target.scrollIntoView({ block: "nearest" });
  }, [open, path]);
  function item(p: MemberPage) {
    return (
      <Link
        key={p.id}
        to={nav.destination(p)}
        aria-current={selected(p) ? "page" : undefined}
      >
        <p.icon />
        <span>{p.label}</span>
        {p.path === "/approvals" && !!badge && (
          <b>{badge > 99 ? "99+" : badge}</b>
        )}
      </Link>
    );
  }
  return (
    <nav
      id="member-sidebar"
      className="mn-side"
      aria-label={msg("主导航")}
      onKeyDown={(event) => {
        const { key, target } = event;
        if (!(target instanceof HTMLElement) || !plainKey(event)) return;
        if (key === "ArrowRight" && target instanceof HTMLButtonElement) {
          event.preventDefault();
          if (target.getAttribute("aria-expanded") === "true")
            focusItem(target.nextElementSibling?.querySelector("a"));
          else setOpen(target.dataset.section);
        } else if (key === "ArrowLeft" || key === "Escape") {
          const group =
            target.closest(".mn-nested")?.previousElementSibling ?? target;
          if (
            !(group instanceof HTMLButtonElement) ||
            group.getAttribute("aria-expanded") !== "true"
          )
            return;
          event.preventDefault();
          setOpen(undefined);
          focusItem(group);
        } else {
          moveFocus(event, "a, button");
        }
      }}
    >
      <div className="mn-sidebody" ref={scroll}>
        <div className="mn-toplinks">{nav.top.map(item)}</div>
        {nav.sections.map((group) => (
          <div key={group.id}>
            <button
              type="button"
              data-section={group.id}
              aria-expanded={open === group.id}
              aria-controls={"nav-" + group.id}
              onClick={() => setOpen(open === group.id ? undefined : group.id)}
            >
              <group.icon />
              <span>{group.label}</span>
              <ChevronDown className="mn-arrow" />
            </button>
            <div
              className="mn-nested"
              id={"nav-" + group.id}
              hidden={open !== group.id}
            >
              {group.items.map(item)}
            </div>
          </div>
        ))}
      </div>
      {!!nav.footer.length && (
        <div className="mn-footlinks">{nav.footer.map(item)}</div>
      )}
    </nav>
  );
}

type ShellProps = {
  nav: MemberNavigation;
  title: string;
  user: { name: string; avatar?: string };
  badge?: number;
  actions?: ReactNode;
  accountItems?: ReactNode;
  servicePath: string;
  children: ReactNode;
};
function AccountPortrait({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <UserRound aria-hidden="true" />;
  return (
    <img
      src={src}
      width="34"
      height="34"
      alt=""
      onError={() => setFailed(true)}
    />
  );
}

function restoreNavigationFocus(event: FocusEvent<HTMLDivElement>) {
  const { target, currentTarget: shell, relatedTarget } = event;
  const old = target.closest<HTMLElement>(
    ".mn-side, .mn-dock, .mn-fold, .mn-back",
  );
  if (!old || relatedTarget || available(old)) return;
  // Only bridge a navigation bar disappearing at the breakpoint. Focus
  // changes in the content, portals and inputs belong to their owner.
  queueMicrotask(() => {
    if (document.activeElement !== document.body || !old.isConnected) return;
    const next = shell.querySelector<HTMLElement>(
      old.matches(".mn-side, .mn-fold") ? ".mn-dock" : ".mn-side",
    );
    if (!next || !available(next)) {
      focusItem(shell.querySelector(".mn-fold"));
      return;
    }
    const link =
      Array.from(next.querySelectorAll("a")).find(
        (item) =>
          target instanceof HTMLAnchorElement && item.href === target.href,
      ) ?? next.querySelector<HTMLAnchorElement>("a[aria-current]");
    const group = link?.closest(".mn-nested")?.previousElementSibling;
    focusItem(
      link && available(link)
        ? link
        : group instanceof HTMLButtonElement
          ? group
          : next.querySelector("a, button"),
    );
  });
}

export function MemberShell({
  nav,
  title,
  user,
  badge,
  actions,
  accountItems,
  servicePath,
  children,
}: ShellProps) {
  const { pathname: path } = useLocation();
  const [collapsed, fold] = useState(false);
  const main = useRef<HTMLElement>(null);
  const last = useRef(path);
  const asEnglish = getLocale() === "en";
  const review = nav.byPath.has("/approvals");
  const tabs = [
    ["/workspace", msg("工作台")],
    ["/wallet", msg("钱包")],
    review ? ["/approvals", msg("审批")] : ["/losses", msg("补损")],
    [servicePath, msg("服务")],
    ["/account", msg("我的")],
  ].filter(([key]) => nav.byPath.has(key) || key === servicePath);
  const top = tabs.some(([k]) => k === path);
  const account = nav.byPath.get("/account");
  useEffect(() => {
    document.title = title + " · GNV SeAT";
    if (last.current === path) return;
    last.current = path;
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [path, title]);
  return (
    <div
      className="mn-shell"
      data-collapsed={collapsed}
      onBlurCapture={restoreNavigationFocus}
    >
      <a
        href="#member-main"
        className="mn-skip"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
      >
        {msg("跳到正文")}
      </a>
      <header className="mn-bar">
        <Link to="/workspace" className="mn-brand">
          <img
            width="36"
            height="36"
            src="/images/glory-navy-logo.png"
            alt=""
          />
          <b>{msg("荣耀海军")}</b>
          <small>SeAT</small>
        </Link>
        <button
          className="mn-icon mn-fold"
          aria-controls="member-sidebar"
          aria-expanded={!collapsed}
          aria-label={collapsed ? msg("展开菜单") : msg("收起菜单")}
          onClick={() => fold((v) => !v)}
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </button>
        {!top && (
          <Link
            className="mn-icon mn-back"
            to={servicePath}
            aria-label={msg("返回服务")}
          >
            <ArrowLeft />
          </Link>
        )}
        <h1>{title}</h1>
        {path === "/workspace" && (
          <time className="mn-today">
            {new Intl.DateTimeFormat(getLocale(), {
              month: "long",
              day: "numeric",
              weekday: "short",
            }).format(new Date())}
          </time>
        )}
        <div className="mn-actions">{actions}</div>
        <button
          className="mn-icon mn-lang"
          title={asEnglish ? "简体中文" : "English"}
          aria-label={asEnglish ? "简体中文" : "English"}
          onClick={() => changeLocale(asEnglish ? "zh-CN" : "en")}
        >
          <Languages />
        </button>
        <Appearance />
        <Menu.Root>
          <Menu.Trigger className="mn-person" aria-label={msg("账户选项")}>
            <AccountPortrait key={user.avatar} src={user.avatar} />
            <strong>{user.name}</strong>
            <ChevronDown />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content
              className="mn-popup"
              align="end"
              sideOffset={7}
              collisionPadding={10}
            >
              {account && (
                <Menu.Item asChild>
                  <Link to={account.path}>
                    <account.icon />
                    {account.label}
                  </Link>
                </Menu.Item>
              )}
              <Menu.Item
                onSelect={() => changeLocale(asEnglish ? "zh-CN" : "en")}
              >
                <Languages />
                {asEnglish ? "简体中文" : "English"}
              </Menu.Item>
              {accountItems}
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      </header>
      <Sidebar key={path} nav={nav} path={path} badge={badge} />
      <main
        id="member-main"
        data-page={path}
        ref={main}
        tabIndex={-1}
        onKeyDown={(event) => {
          // Only direct view buttons in a labelled navigation landmark.
          // Search fields, nested menus and previous/next controls keep their keys.
          if (!(event.target instanceof HTMLButtonElement)) return;
          const nav = event.target.parentElement;
          if (
            nav?.matches("nav[aria-label]") &&
            nav.querySelector(
              ":scope > button[aria-current=page], :scope > button[aria-pressed]",
            )
          )
            moveFocus(event, "button", "horizontal", false, nav);
        }}
      >
        {children}
      </main>
      <nav
        className="mn-dock"
        aria-label={msg("主导航")}
        onKeyDown={(event) => moveFocus(event, "a", "horizontal")}
      >
        {tabs.map(([key, label]) => {
          const Icon = nav.byPath.get(key)?.icon ?? Grid2X2;
          return (
            <Link
              to={key}
              key={key}
              aria-current={
                key === path
                  ? "page"
                  : !top && key === servicePath
                    ? "location"
                    : undefined
              }
              data-active={key === path || (!top && key === servicePath)}
              onClick={(e) => {
                if (key === path) {
                  e.preventDefault();
                  window.scrollTo(0, 0);
                }
              }}
            >
              <Icon />
              {label}
              {key === "/approvals" && !!badge && (
                <b>{badge > 99 ? "99+" : badge}</b>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

export function ServiceDirectory({
  nav,
  query,
  onQuery,
}: {
  nav: MemberNavigation;
  query: string;
  onQuery: (value: string) => void;
}) {
  const match = (p: MemberPage) =>
    p.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  const sections = [
    ...nav.sections.map((group) => {
      const requests = nav.byPath.get("/requests");
      return group.id === "benefits" && requests && !group.items.some(p=>p.path===requests.path)
        ? {...group,items:[requests,...group.items]} : group;
    }),
    { id: "more", label: msg("更多"), items: nav.sections.some(g=>g.id==="benefits") ? nav.footer : [...nav.top.filter(p=>p.path==="/requests"),...nav.footer] },
  ]
    .map((g) => ({ ...g, items: g.items.filter(match) }))
    .filter((g) => g.items.length);
  return (
    <div className="mn-directory">
      <SearchBox label={msg("搜索服务")} value={query} onChange={onQuery} />
      {sections.map((g) => (
        <section className="mn-card" key={g.id}>
          <h2>{g.label}</h2>
          <div
            className="mn-shortcuts"
            onKeyDown={(event) => moveFocus(event, "a", "horizontal")}
          >
            {g.items.map((p) => (
              <Link to={nav.destination(p)} key={p.id}>
                <p.icon />
                {p.label}
              </Link>
            ))}
          </div>
        </section>
      ))}
      {!sections.length && (
        <StateBlock
          state="empty"
          title={msg("没有匹配的服务")}
          action={msg("清空搜索")}
          onAction={() => onQuery("")}
        />
      )}
    </div>
  );
}

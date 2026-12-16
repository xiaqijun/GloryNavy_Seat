import { msg } from "@/lib/i18n";
import { useQuery } from "@tanstack/react-query";
import { Suspense, useEffect, useRef, useState } from "react";
import { House, Globe2, PanelLeftClose, PanelLeftOpen, PanelsTopLeft, RefreshCw } from "lucide-react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { IconAction } from "@/components/ui/icon-action";
import { getModuleCatalog } from "@/app/catalog";
import { selectPages } from "@/app/module-registry";
import { frontendModules } from "@/app/modules";
import { SidebarNavigation } from "@/app/sidebar-navigation";
import { PageTitleOutlet } from "@/app/page-title-context";
import { PageBoundary } from "@/app/page-boundary";
import { AccountEntry, useSession } from "@/modules/identity";
import { loginErrorSearch } from "@/modules/eve/use-login-error";
import { useManagementAccess } from "@/modules/access";
import { LanguageSwitch } from "@/components/language-switch";
import { ThemeSwitch } from "@/components/theme-switch";
import { getContext as getApprovalContext } from "@/modules/approval/api";
import { warmNavigationPages } from "@/app/navigation-warmup";
import { queryClient } from "@/lib/query";
import "./macos-workspace.css";

export default function MemberApp() {
  const memberSession = useSession(true);
  const catalog = useQuery({
    queryKey: ["host", "modules"],
    enabled: !!memberSession.data?.session,
    queryFn: ({ signal }) => getModuleCatalog(signal),
    select: (active) => selectPages(frontendModules, active),
  });
  const pages = catalog.data ?? [];
  // Module discovery and access are independent authenticated reads. Start
  // them together so the first protected page does not pay two network RTTs.
  const management = useManagementAccess(!!memberSession.data?.session);
  const location = useLocation();
  const pathname = location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  const [titleOutlet, setTitleOutlet] = useState<HTMLDivElement | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const approvalAccess = useQuery({
    queryKey: ["approval", "context", memberSession.data?.session?.user_id],
    queryFn: ({ signal }) => getApprovalContext(signal),
    enabled:
      pages.some((p) => p.permission === "approval.self") &&
      !!memberSession.data?.session,
    refetchInterval: 30000,
  });
  const canOpen = (page: (typeof pages)[number]) =>
    (!page.administratorOnly ||
      (management.access.isSuccess &&
        management.access.data.administrator === true)) &&
    (!page.permission ||
      (page.permission === "approval.self"
        ? approvalAccess.isSuccess && approvalAccess.data.allowed === true
        : page.permission === "access.members.read"
          ? management.access.isSuccess &&
            management.access.data.administrator === true
          : page.permission === "eve.sync.manage"
            ? management.access.isSuccess &&
              (management.access.data.administrator === true ||
                management.access.data.can_manage_sync === true)
            : management.allowed));
  const visiblePages = pages.filter(canOpen);
  const visibleNavigationIds = visiblePages
    .filter((page) => page.navigation !== false)
    .map((page) => page.id)
    .join("|");
  const administratorPage = pages.find(
    (page) => page.path === pathname && page.administratorOnly,
  );
  const currentPage = visiblePages.find(
    (page) => page.path === pathname,
  );
  const currentPageVisible = !!currentPage;
  const PageIcon = currentPage?.icon;
  // Only load a route after the session and its page-level access are known.
  useEffect(() => {
    if (memberSession.data?.session && currentPage)
      void currentPage.preload().catch(() => {});
  }, [memberSession.data?.session, currentPage]);
  useEffect(() => {
    if (!memberSession.data?.session || !visibleNavigationIds) return;
    return warmNavigationPages(
      visiblePages,
      pathname,
      () => queryClient.isFetching() > 0,
    );
    // The authorization-derived page IDs are the warmup queue's identity.
    // Route changes must not restart a queue that is already warming.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberSession.data?.session?.user_id, visibleNavigationIds]);
  const standalone = frontendModules
    .flatMap((m) => m.pages)
    .some((p) => p.path === pathname && p.layout === "standalone");
  const previousPath = useRef(pathname);
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    document.getElementById("main")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [pathname]);
  if (pathname === "/login")
    return <Navigate to={{ pathname: "/", search: loginErrorSearch(location.search) }} replace />;
  if (memberSession.isError)
    return (
      <main className="session-recovery">
        <div className="error-panel" role="alert">
          <p>{msg("登录状态暂不可用，请重试。")}</p>
          <IconAction
            label={msg("重试登录状态")}
            disabled={memberSession.isFetching}
            onClick={() => void memberSession.refetch()}
          >
            <RefreshCw aria-hidden="true" />
          </IconAction>
        </div>
      </main>
    );
  if (!memberSession.data) return <p role="status">{msg("正在检查登录状态")}</p>;
  if (!memberSession.data.session) {
    // Do not forward member filters or object IDs to the public landing page.
    const lang = new URLSearchParams(location.search).get("lang");
    const search = new URLSearchParams(loginErrorSearch(location.search));
    if (lang === "en" || lang === "zh-CN") search.set("lang", lang);
    return <Navigate to={{ pathname: "/", search: search.toString() }} replace />;
  }
  return (
    <div
      className={standalone ? "auth-shell" : "app-shell"}
      data-sidebar={standalone ? undefined : sidebarOpen ? "open" : "closed"}
    >
      <a className="skip-link" href="#main">
        {msg("跳转到主要内容")}{" "}
      </a>
      {!standalone && (
        <aside id="member-sidebar" className="sidebar">
          <Link to="/" className="brand" aria-label={msg("GloryNavy 首页")}>
            <img
              className="brand-mark"
              src="/images/glory-navy-logo.png"
              width={40}
              height={40}
              alt=""
            />
            <span>
              GloryNavy<small>{msg("军团管理平台")}</small>
            </span>
          </Link>
          <SidebarNavigation
            key={pathname}
            pathname={pathname}
            pages={visiblePages.filter((page) => page.navigation !== false)}
          />
        </aside>
      )}
      <div className={standalone ? "auth-main-shell" : "main-shell"}>
        {standalone && (
          <div className="auth-language">
            <ThemeSwitch />
            <LanguageSwitch />
          </div>
        )}
        {!standalone && (
          <header className="topbar">
            <div className="topbar-leading">
              <IconAction
                className="workspace-sidebar-toggle"
                variant="ghost"
                label={sidebarOpen ? msg("隐藏侧栏") : msg("显示侧栏")}
                aria-controls="member-sidebar"
                aria-expanded={sidebarOpen}
                onClick={() => setSidebarOpen((open) => !open)}
              >
                {sidebarOpen ? <PanelLeftClose aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
              </IconAction>
              {currentPage && PageIcon && (
                <div className="window-page-title" id="window-page-heading" key={currentPage.id}>
                  <PageIcon className="window-page-icon" size={20} aria-hidden="true" />
                  <div className="window-title-outlet" ref={setTitleOutlet}>
                    <span className="window-title-fallback">{currentPage.label}</span>
                  </div>
                </div>
              )}
            </div>
            <div className="topbar-actions">
              {currentPage && memberSession.data?.member_preview === true &&
              document.documentElement.hasAttribute("data-member-preview") ? (
                <IconAction label={msg("体验新版")} asChild>
                  <a href={`/member.html#${currentPage.path}${location.search}`}>
                    <PanelsTopLeft aria-hidden="true" />
                  </a>
                </IconAction>
              ) : (
                <span className="environment-tag" title={msg("国际服 · Tranquility")}>
                  <Globe2 size={14} aria-hidden="true" />
                  <span>{msg("国际服 · Tranquility")}</span>
                </span>
              )}
              <ThemeSwitch />
              <LanguageSwitch />
              {pages.some((page) => page.id === "eve.account") && (
                <AccountEntry />
              )}
            </div>
          </header>
        )}
        <main id="main" tabIndex={-1} aria-labelledby={currentPage && !standalone ? "window-page-heading" : undefined}>
          {catalog.isPending ? (
            <p role="status" className="muted">
              {msg("正在加载")}{" "}
            </p>
          ) : catalog.isError ? (
            <div className="error-panel" role="alert">
              <p>{msg("页面配置暂不可用，请重试。")}</p>
              <IconAction
                label={msg("重新加载页面配置")}
                onClick={() => void catalog.refetch()}
              >
                <RefreshCw aria-hidden="true" />
              </IconAction>
            </div>
          ) : administratorPage &&
            !currentPageVisible &&
            management.access.isPending ? (
            <p role="status" className="muted">
              {msg("正在加载")}
            </p>
          ) : administratorPage &&
            !currentPageVisible &&
            management.access.isError ? (
            <div className="error-panel" role="alert">
              <p>{management.access.error.message}</p>
              <IconAction
                label={msg("重试")}
                onClick={() => void management.access.refetch()}
              >
                <RefreshCw aria-hidden="true" />
              </IconAction>
            </div>
          ) : (
            <PageBoundary key={pathname}>
              <Suspense
                fallback={
                  <p role="status" className="muted">
                    {msg("正在加载")}{" "}
                  </p>
                }
              >
                <Routes>
                  {pages
                    .filter((page) => !page.administratorOnly || canOpen(page))
                    .map(({ id, path, component: Page }) => (
                      <Route
                        key={id}
                        path={path}
                        element={
                          <PageTitleOutlet.Provider value={!standalone && currentPage ? titleOutlet : null}>
                            <Page />
                          </PageTitleOutlet.Provider>
                        }
                      />
                    ))}
                  <Route
                    path="*"
                    element={
                      <div className="empty-page">
                        <h1>{msg("页面不存在")}</h1>
                        <IconAction label={msg("返回工作台")} asChild>
                          <Link to="/workspace">
                            <House aria-hidden="true" />
                          </Link>
                        </IconAction>
                      </div>
                    }
                  />
                </Routes>
              </Suspense>
            </PageBoundary>
          )}
        </main>
      </div>
    </div>
  );
}


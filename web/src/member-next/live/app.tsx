import { Button } from "../ui";
import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getModuleCatalog } from "@/app/catalog";
import { frontendModules } from "@/app/modules";
import { selectPages } from "@/app/module-registry";
import { PageBoundary } from "@/app/page-boundary";
import { useSession } from "@/modules/identity";
import { watchMemberSession } from "@/modules/identity/session-events";
import type { Session } from "@/modules/identity/api";
import { useManagementAccess } from "@/modules/access";
import { getContext } from "@/modules/approval/api";
import { getProfile } from "@/modules/community/api";
import { CommunityProfile } from "@/modules/community/profile-card";
import { msg } from "@/lib/i18n";
import { APIError } from "@/lib/http";
import { MemberShell, ServiceDirectory } from "../shell";
import { memberNavigation } from "../navigation";
import { StateBlock } from "../ui";
import { mayOpen } from "./access";
import { usePeriod } from "./period";
import { useQueue } from "./queue";
import "./operations/operations.css";
const Support = lazy(() => import("./operations/support"));
const Exchange = lazy(() => import("./operations/exchange"));
const Approvals = lazy(() =>
  import("@/modules/approval/page").then((module) => ({
    default: module.Workspace,
  })),
);
const Requests = lazy(() => import("./requests"));
const Workbench = lazy(() => import("./workbench"));
const Wallet = lazy(() => import("./wallet"));
const Account = lazy(() => import("./account"));
const Attendance = lazy(() => import("./corporation/attendance"));
const Members = lazy(() => import("./corporation/members"));
const Structures = lazy(() => import("./corporation/structures"));
const Loadouts = lazy(() => import("./services/fittings"));
const Training = lazy(() => import("./services/skills"));
const Trade = lazy(() => import("./services/trade"));
const Lending = lazy(() => import("./member-services/lending"));
const Loyalty = lazy(() => import("./member-services/loyalty"));
const Feedback = lazy(() => import("./member-services/feedback"));
const Guide = lazy(() => import("./member-services/guide"));
const Operations = lazy(() =>
  import("@/modules/system/operations-page").then((m) => ({
    default: m.OperationsWorkspace,
  })),
);
const Access = lazy(() =>
  import("@/modules/access/management-page").then((m) => ({
    default: m.Management,
  })),
);
const Sentry = lazy(() =>
  import("@/modules/sentry/page").then((m) => ({ default: m.Workspace })),
);
const Rewards = lazy(() => import("./administration/catalog"));
const Sync = lazy(() => import("./administration/sync"));
const Channels = lazy(() => import("./administration/channels"));
const System = lazy(() => import("./administration/system"));
import "./administration/administration.css";
const waiting = <StateBlock state="loading" title={msg("正在加载")} />;
function Legacy({ target }: { target: string }) {
  useEffect(() => {
    window.location.replace(target);
  }, [target]);
  return waiting;
}
export function LiveApp() {
  const auth = useSession();
  const { pathname, search } = useLocation();
  const client = useQueryClient();
  const session = auth.isSuccess ? auth.data.session : null;
  const uid = session?.user_id;
  useEffect(() => {
    if (uid) return watchMemberSession(client);
  }, [client, uid]);
  useEffect(() => {
    // Never re-use another account's navigation, cached lists or account panels.
    if (auth.isPending) return;
    const offSession = {
      predicate: (q: { queryKey: readonly unknown[] }) =>
        !(q.queryKey[0] === "identity" && q.queryKey[1] === "session"),
    };
    if (!uid) client.removeQueries(offSession);
    return () => {
      client.removeQueries(offSession);
    };
  }, [uid, auth.isPending, client]);
  if (auth.isPending) return waiting;
  if (
    auth.isError &&
    !(auth.error instanceof APIError && auth.error.status === 401)
  )
    return (
      <StateBlock
        state="error"
        title={msg("登录状态暂不可用，请重试。")}
        action={msg("重试")}
        onAction={() => void auth.refetch()}
      />
    );
  if (!session)
    return (
      <div className="lm-login">
        <img alt="" width="64" height="64" src="/images/glory-navy-logo.png" />
        <h1>{msg("请先登录")}</h1>
        <a href="/login" className="mn-link">
          {msg("EVE 登录")}
        </a>
      </div>
    );
  if (auth.data?.member_preview !== true) {
    // Fall back only to declared SPA routes. Never navigate to raw hash input.
    const page = frontendModules
      .flatMap((m) => m.pages)
      .find((p) => p.path === pathname && p.layout !== "standalone");
    return <Legacy target={page ? page.path + search : "/workspace"} />;
  }
  return <Site key={session.user_id} session={session} />;
}
function Site({ session }: { session: Session }) {
  const { pathname: path, search } = useLocation();
  const user = session.user_id;
  const catalog = useQuery({
    queryKey: ["host", "modules"],
    queryFn: ({ signal }) => getModuleCatalog(signal),
    select: (active) => selectPages(frontendModules, active),
    refetchInterval: 60000,
  });
  const pages = catalog.isSuccess ? catalog.data : [];
  const hasAccess = pages.some((p) => p.id === "access.management");
  const management = useManagementAccess(hasAccess);
  const rules =
    hasAccess && management.access.isSuccess
      ? management.access.data
      : undefined;
  const hasCommunity = pages.some((p) => p.id === "community.qq-admin");
  const profile = useQuery({
    queryKey: ["community", "profile", user],
    queryFn: ({ signal }) => getProfile(signal),
    enabled: hasCommunity,
    refetchOnWindowFocus: true,
  });
  const ready = !hasCommunity || profile.data?.complete === true;
  const hasApproval =
    ready && pages.some((p) => p.permission === "approval.self");
  const approval = useQuery({
    queryKey: ["approval", "context", user],
    queryFn: ({ signal }) => getContext(signal),
    enabled: hasApproval,
    refetchInterval: 30000,
  });
  const allowed =
    hasApproval && approval.isSuccess && approval.data.allowed === true;
  const nav = memberNavigation(pages.filter((p) => mayOpen(p, rules, allowed)));
  const queue = useQueue(user, "pending", allowed);
  const [query, setQuery] = useState("");
  const period = usePeriod();
  const [hidden, setHidden] = useState(false);
  const money = { hidden, toggle: () => setHidden((v) => !v), period };
  const main = session.main_character ?? session.character;
  if (catalog.isPending) return waiting;
  if (catalog.isError)
    return (
      <StateBlock
        state="error"
        title={msg("页面配置暂不可用，请重试。")}
        action={msg("重试")}
        onAction={() => void catalog.refetch()}
      />
    );
  if (path === "/")
    return <Navigate to={{ pathname: "/workspace", search }} replace />;
  const registered = pages.find((p) => p.path === path);
  const page = nav.byPath.get(path);
  const trading =
    page &&
    ["eve.contracts", "market.appraisal", "courier.service"].includes(page.id);
  const directory = path === "/services";
  const accessCheck =
    registered?.permission === "approval.self" ? approval : management.access;
  const checking =
    !!(registered?.permission || registered?.administratorOnly) &&
    (registered.permission === "approval.self" ? hasApproval : hasAccess);
  const accessIssue =
    (hasAccess && management.access.isError) ||
    (hasApproval && approval.isError);
  const retry = () => {
    if (hasAccess) void management.access.refetch();
    if (hasApproval) void approval.refetch();
  };
  // The host allows recovery, structures and QQ administration without
  // a completed profile. Help is static. Keep the requested hash on save.
  const needsProfile =
    !ready &&
    registered &&
    ![
      "eve.account",
      "system.help",
      "structures.overview",
      "community.qq-admin",
    ].includes(registered.id);

  function pageTitle() {
    if (directory) return msg("服务");
    if (page) return page.label;
    const check = needsProfile ? profile : checking ? accessCheck : null;
    if (check?.isPending) return msg("正在加载");
    if (check?.isError) return msg("读取失败");
    return needsProfile ? msg("社区资料") : msg("无权限");
  }

  function renderPage() {
    if (directory)
      return <ServiceDirectory nav={nav} query={query} onQuery={setQuery} />;
    if (needsProfile) {
      if (profile.isPending) return waiting;
      if (profile.isError)
        return (
          <StateBlock
            state="error"
            title={msg("社区资料读取失败，请重试。")}
            action={msg("重试")}
            onAction={() => void profile.refetch()}
          />
        );
      return (
        <section className="lm-onboarding">
          <h2>{msg("请先补全 QQ 号与昵称")}</h2>
          <CommunityProfile userID={user} csrf={session.csrf_token} />
        </section>
      );
    }
    if (!page) {
      if (checking && accessCheck.isPending) return waiting;
      if (checking && accessCheck.isError)
        return (
          <StateBlock
            state="error"
            title={msg("授权状态读取失败，请重试。")}
            action={msg("重试")}
            onAction={retry}
          />
        );
      return (
        <StateBlock
          state="denied"
          title={msg("当前身份无权查看该页面")}
          action={msg("返回工作台")}
          onAction={() => window.location.replace("#/workspace")}
        />
      );
    }
    if (
      ["/fittings", "/skills", "/contracts"].includes(path) &&
      new URLSearchParams(search).get("member") &&
      !rules?.administrator
    ) {
      if (hasAccess && management.access.isPending) return waiting;
      if (hasAccess && management.access.isError)
        return (
          <StateBlock
            state="error"
            title={msg("授权状态读取失败，请重试。")}
            action={msg("重试")}
            onAction={retry}
          />
        );
      return (
        <StateBlock
          state="denied"
          title={msg("当前身份无权查看该页面")}
          action={msg("我的角色")}
          onAction={() => window.location.replace("#" + path)}
        />
      );
    }
    switch (page.id) {
      case "system.operations":
        return (
          <div className="ma-page">
            <Operations
              user={user}
              member={{
                approval: allowed,
                structures: nav.byPath.has("/structures"),
                members: nav.byPath.has("/members"),
              }}
            />
          </div>
        );
      case "access.management":
        return (
          <div className="ma-page">
            <Access member user={user} csrf={session.csrf_token} />
          </div>
        );
      case "sentry.keys":
        return (
          <div className="ma-page">
            <Sentry member csrf={session.csrf_token} />
          </div>
        );
      case "exchange.catalog":
        return <Rewards user={user} csrf={session.csrf_token} />;
      case "eve.sync":
        return <Sync user={user} csrf={session.csrf_token} />;
      case "reminder.manage":
      case "community.qq-admin":
        return (
          <Channels
            user={user}
            csrf={session.csrf_token}
            bot={page.id === "community.qq-admin"}
            nav={nav}
          />
        );
      case "system.status":
        return <System user={user} nav={nav} />;
      case "loan.home":
      case "loan.operations":
        return <Lending session={session} path={path} />;
      case "lp.query":
        return <Loyalty user={user} />;
      case "feedback.requests":
        return <Feedback session={session} />;
      case "system.help":
        return <Guide nav={nav} />;
      case "fittings.overview":
        return <Loadouts session={session} />;
      case "skills.overview":
        return <Training session={session} />;
      case "eve.contracts":
      case "market.appraisal":
      case "courier.service":
        return (
          <Trade
            path={path}
            session={session}
            contracts={nav.byPath.has("/contracts")}
            market={nav.byPath.has("/appraisal")}
            courier={nav.byPath.has("/courier")}
          />
        );
      case "attendance.overview":
        return (
          <Attendance
            session={session}
            admin={rules?.administrator === true}
            checking={hasAccess && management.access.isPending}
          />
        );
      case "access.members":
        return <Members actor={user} />;
      case "structures.overview":
        return <Structures user={user} />;
      case "approval.queue":
        return (
          <div className="op-business">
            <Approvals member user={user} csrf={session.csrf_token} />
          </div>
        );
      case "welfare.losses":
      case "welfare.home":
        return (
          <div className="op-business">
            <Support
              session={session}
              canReview={allowed}
              losses={page.id === "welfare.losses"}
            />
          </div>
        );
      case "exchange.overview":
        return (
          <div className="op-business">
            <Exchange session={session} canReview={allowed} />
          </div>
        );
      case "system.requests":
        return <Requests member={{ session, nav, access: rules }} />;
      case "system.home":
        return (
          <Workbench
            user={user}
            nav={nav}
            money={money}
            resolving={hasApproval && approval.isPending}
          />
        );
      case "wallet.home":
        return (
          <Wallet
            user={user}
            money={money}
            admin={rules?.administrator === true}
            checking={hasAccess && management.access.isPending}
          />
        );
      case "eve.account":
        return (
          <Account
            session={session}
            access={rules}
            modules={pages
              .filter((p) => ready || p.id !== "reminder.manage")
              .map((p) => p.id)}
          />
        );
      default:
        return (
          <StateBlock state="denied" title={msg("当前身份无权查看该页面")} />
        );
    }
  }
  const counts =
    allowed && !approval.data.unavailable.length && queue.isSuccess && queue.data.unavailable.length === 0
      ? queue.data.counts
      : undefined;
  return (
    <MemberShell
      nav={nav}
      title={pageTitle()}
      user={{
        name: main.name,
        avatar:
          "https://images.evetech.net/characters/" +
          main.id +
          "/portrait?size=64",
      }}
      badge={
        counts ? (counts.pending ?? 0) + (counts.fulfillment ?? 0) : undefined
      }
      servicePath="/services"
    >
      {accessIssue && !checking && (
        <div role="alert" className="lm-notice">
          {msg("授权状态读取失败，请重试。")}{" "}
          <Button variant="link" className="mn-link" onClick={retry}>
            {msg("重试")}
          </Button>
        </div>
      )}
      <PageBoundary key={trading ? "trade" : path}>
        <Suspense fallback={waiting}>{renderPage()}</Suspense>
      </PageBoundary>
    </MemberShell>
  );
}

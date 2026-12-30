import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  HashRouter,
  Link,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { DropdownMenu as Menu } from "radix-ui";
import {
  Check,
  ClipboardList,
  Monitor,
  RotateCcw,
  Smartphone,
  UserRound,
} from "lucide-react";
import { initializeLocale } from "@/lib/i18n";
import {
  initializeTheme,
  setThemePreference,
  themeStorageKey,
} from "@/lib/theme";
import { MemberShell, ServiceDirectory } from "@/member-next/shell";
import { MemberAntProvider } from "@/member-next/ant-provider";
import {
  Button,
  ToastProvider,
  Panel,
  StateBlock,
  Facts,
} from "@/member-next/ui";
import {
  sampleNavigation,
  type PreviewRole,
} from "@/member-next/preview/catalog";
import { Workbench, WalletPanel } from "@/member-next/preview/workbench";
import { examples as reviews } from "@/member-next/preview/examples";
import { RecordList } from "@/member-next/preview/records";
import { t } from "./copy";
import {
  examples,
  tasks,
  kinds,
  allKinds,
  available,
  type Kind,
  type Draft,
} from "./model";
import { Center } from "./center";
import "@/member-next/ui.css";
import "@/member-next/shell.css";
import "@/member-next/preview/preview.css";
import "./center.css";

initializeLocale();
initializeTheme();
try {
  if (!localStorage.getItem(themeStorageKey)) setThemePreference("dark");
} catch {
  /* use the system choice */
}
const sizes = {
  "1080p": [1920, 1080],
  laptop: [1536, 760],
  "2k": [2560, 1440],
  "4k": [3840, 2160],
  phone: [390, 844],
};
const size = new URLSearchParams(location.search).get("size") || "";
const label = t("申请中心", "Requests");
const roles = {
  admin: t("管理员", "Administrator"),
  reviewer: t("审批专员", "Reviewer"),
  member: t("普通成员", "Member"),
};
const launchers: Record<string, Kind[]> = {
  "/losses": ["srp", "solo"],
  "/welfare": allKinds.slice(0, 6),
  "/loans": ["loan", "contribution"],
  "/loans/operations": ["loan", "contribution"],
  "/exchange": ["exchange"],
};
const home = "/requests";
const team = reviews.filter((r) => r.kind !== "4");
const roleKey = "ac-sample-role";
export function Demo() {
  const { pathname: path } = useLocation();
  const go = useNavigate();
  const [rows, setRows] = useState(examples);
  const [retryDrafts, saveFailed] = useState<Draft[]>([]);
  const [query, search] = useState("");
  const [hidden, hide] = useState(false);
  const [role, choose] = useState<PreviewRole>(() => {
    const saved = sessionStorage.getItem(roleKey);
    return saved === "reviewer" || saved === "member" ? saved : "admin";
  });
  const [partial, fail] = useState(false);
  const [reload, reset] = useState(0);
  const nav = sampleNavigation(role);
  const page = {
    id: "sample.requests",
    path: home,
    label,
    icon: ClipboardList,
  };
  nav.top.splice(1, 0, page);
  nav.byPath.set(home, page);
  const serviceNav = {
    ...nav,
    sections: nav.sections.map((g) =>
      g.id === "benefits" ? { ...g, items: [page, ...g.items] } : g,
    ),
  };
  const title =
    path === "/services"
      ? t("服务", "Services")
      : (nav.byPath.get(path)?.label ??
        nav.byPath.get("/loans/operations")?.label);
  const staff = role !== "member";
  const queue = role === "reviewer" ? team.filter((r) => r.kind === "0") : team;
  const pending = tasks(available(rows, partial)).length;
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const id = setTimeout(() => setBusy(false), 700);
    return () => clearTimeout(id);
  }, [busy]);
  function change(r: PreviewRole) {
    sessionStorage.setItem(roleKey, r);
    choose(r);
    search("");
    go(home, { replace: true });
  }
  function restore() {
    setRows(examples());
    saveFailed([]);
    fail(false);
    setBusy(false);
    search("");
    reset((x) => x + 1);
    go(home, { replace: true });
  }
  if (path === "/") return <Navigate to={home} replace />;
  const renderRole = () => (
    <Menu.RadioGroup
      value={role}
      onValueChange={(value) => change(value as PreviewRole)}
    >
      <Menu.Label>{t("模拟身份", "Sample role")}</Menu.Label>
      {Object.entries(roles).map(([id, name]) => (
        <Menu.RadioItem key={id} value={id}>
          <UserRound />
          {name}
          <Menu.ItemIndicator>
            <Check />
          </Menu.ItemIndicator>
        </Menu.RadioItem>
      ))}
    </Menu.RadioGroup>
  );
  const sampleMenu = (
    <>
      {renderRole()}
      <Menu.Separator />
      <Menu.CheckboxItem
        checked={partial}
        onCheckedChange={(v) => {
          fail(!!v);
          go(home);
        }}
      >
        {t("模拟贷款服务异常", "Simulate loan outage")}
        <Menu.ItemIndicator>
          <Check />
        </Menu.ItemIndicator>
      </Menu.CheckboxItem>
      <Menu.Item
        onSelect={() => {
          go(home);
          setBusy(true);
        }}
      >
        {t("模拟加载", "Simulate loading")}
      </Menu.Item>
      <Menu.Item onSelect={restore}>
        <RotateCcw />
        {t("重置模拟记录", "Reset sample records")}
      </Menu.Item>
    </>
  );
  const preview = (
    <Menu.Root>
      <Menu.Trigger className="mn-lab ac-demo">
        <span aria-hidden="true" />
        {t("模拟数据", "Sample data")}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className="mn-popup"
          align="end"
          sideOffset={5}
          collisionPadding={10}
        >
          {sampleMenu}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
  const resize = (
    <Menu.Root>
      <Menu.Trigger
        aria-label={t("预览尺寸", "Preview size")}
        className="mn-icon ac-size"
      >
        <Monitor />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={5} className="mn-popup">
          <Menu.Label>{t("预览尺寸", "Preview size")}</Menu.Label>
          {Object.entries(sizes).map(([value, [w, h]]) => (
            <Menu.Item key={value} asChild>
              <a href={"?size=" + value + location.hash} target="_top">
                {value === "phone" ? <Smartphone /> : <Monitor />}
                {w} × {h}
              </a>
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
  const quick = (
    <Link to={home} className="ac-quick">
      <ClipboardList size={17} />
      {label}
      {pending > 0 && <b>{pending}</b>}
    </Link>
  );
  function view() {
    if (path === home)
      return (
        <Center
          key={reload}
          {...{ rows, setRows, busy, partial, retryDrafts, saveFailed }}
          canFund={role === "admin"}
          retry={() => {
            setBusy(true);
            fail(false);
          }}
        />
      );
    if (path === "/workspace")
      return (
        <>
          <div className="ac-phone-link">{quick}</div>
          <Workbench
            nav={nav}
            items={staff ? queue : []}
            hidden={hidden}
            toggle={() => hide(!hidden)}
          />
        </>
      );
    if (path === "/services")
      return (
        <ServiceDirectory nav={serviceNav} query={query} onQuery={search} />
      );
    if (path === "/approvals")
      return staff ? (
        <RecordList rows={queue} />
      ) : (
        <Navigate replace to={home} />
      );
    if (path === "/wallet")
      return (
        <div className="mn-wallet-sample">
          <WalletPanel hidden={hidden} toggle={() => hide(!hidden)} />
        </div>
      );
    if (path === "/account")
      return (
        <Panel title={t("我的角色", "My characters")}>
          <Facts
            items={[
              [t("角色", "Character"), "Hajimi6"],
              [t("模拟身份", "Sample role"), roles[role]],
            ]}
          />
          {quick}
        </Panel>
      );
    if (launchers[path])
      return (
        <Panel title={title}>
          <div className="ac-launch">
            {launchers[path].map((k) => (
              <Button
                key={k}
                variant="outline"
                onClick={() => go(home + "?new=" + k)}
              >
                {kinds[k].label}
              </Button>
            ))}
            <Button onClick={() => go(home)}>
              {t("我的申请", "My requests")}
            </Button>
          </div>
        </Panel>
      );
    return (
      <StateBlock
        state="empty"
        title={t(
          "此预览仅演示申请相关流程",
          "This preview covers request workflows",
        )}
        action={t("返回申请中心", "Back to requests")}
        onAction={() => go(home)}
      />
    );
  }
  return (
    <MemberShell
      nav={nav}
      title={title || label}
      user={{ name: "千珏", avatar: "/images/home-avatar.png" }}
      servicePath="/services"
      actions={
        <>
          {path === "/workspace" && quick}
          {preview}
          {resize}
        </>
      }
      accountItems={sampleMenu}
      badge={staff ? queue.filter((v) => v.state < 2).length : 0}
    >
      <div className="mn-page" key={path}>
        {view()}
      </div>
    </MemberShell>
  );
}
export function Canvas({ dims: [w, h] }: { dims: number[] }) {
  const ratio = () => Math.min(1, innerWidth / w, (innerHeight - 48) / h);
  const [scale, setScale] = useState(ratio);
  useEffect(() => {
    const update = () => setScale(ratio());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  });
  return (
    <div className="mn-canvas ac-canvas">
      <nav>
        {Object.entries(sizes).map(([value, [width, height]]) => (
          <a
            href={"?size=" + value + location.hash}
            key={value}
            aria-current={value === size ? "page" : undefined}
          >
            {width} × {height}
          </a>
        ))}
        <a href={location.pathname + location.hash}>
          {t("实际窗口", "Actual size")}
        </a>
      </nav>
      <iframe
        title={label}
        width={w}
        height={h}
        style={{
          top: "calc(50% + 24px)",
          transform: "translate(-50%, -50%) scale(" + scale + ")",
        }}
        src={location.pathname + (location.hash || "#/requests")}
      />
    </div>
  );
}
const dims = sizes[size as keyof typeof sizes];
createRoot(document.getElementById("root")!).render(
  Array.isArray(dims) ? (
    <Canvas dims={dims} />
  ) : (
    <HashRouter>
      <ToastProvider>
        <MemberAntProvider>
          <Demo />
        </MemberAntProvider>
      </ToastProvider>
    </HashRouter>
  ),
);

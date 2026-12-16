import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { DropdownMenu as Menu } from "radix-ui";
import { Blocks, Check } from "lucide-react";
import { msg } from "@/lib/i18n";
import { useToast } from "@/components/ui/toast-context";
import { MemberShell, ServiceDirectory } from "../shell";
import { Panel, StateBlock, Facts, Status } from "../ui";
import { sampleNavigation, type PreviewRole } from "./catalog";
import { Workbench, WalletPanel } from "./workbench";
import { examples as data } from "./examples";
import { Gallery } from "./gallery";
import { RecordList } from "./records";

const roles = {
  admin: msg("管理员"),
  reviewer: msg("审批专员"),
  member: msg("普通成员"),
};
const users = { admin: "千珏", reviewer: "青岚", member: "林舟" };
const paths = new Map([
  ["/components", msg("组件库")],
  ["/services", msg("服务")],
  ["/requests", msg("我的申请")],
]);
function Preview() {
  const { pathname: path } = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const [query, search] = useState("");
  const [role, choose] = useState<PreviewRole>(() => {
    try {
      const r = sessionStorage.getItem("seat.preview.role");
      if (r === "member" || r === "reviewer") return r;
    } catch {
      /* optional */
    }
    return "admin";
  });
  const [hidden, hide] = useState(false);
  const toggle = () => hide((v) => !v);
  const nav = sampleNavigation(role),
    page = nav.byPath.get(path);
  const title = paths.get(path) ?? page?.label;
  const own = data.filter((r) => r.name === users[role]);
  const records =
    role === "admin"
      ? data
      : role === "reviewer"
        ? data.filter((r) => ["0", "4"].includes(r.kind))
        : own;
  const selectRole = (r: PreviewRole) => {
    if (r === role) return;
    const next = sampleNavigation(r);
    if (!next.byPath.has(path) && !paths.has(path)) {
      navigate("/workspace", { replace: true });
      toast.info(msg("当前身份无权查看该页面，已返回工作台"));
    }
    choose(r);
    search("");
    try {
      sessionStorage.setItem("seat.preview.role", r);
    } catch {
      /* optional */
    }
  };
  if (path === "/") return <Navigate to="/workspace" replace />;
  const actions = (
    <>
      <span className="mn-preview-flag">{msg("模拟数据")}</span>
      <Link className="mn-lab" to="/components" aria-label={msg("组件库")}>
        <Blocks size={17} />
        <span>{msg("组件库")}</span>
      </Link>
    </>
  );
  const menu = (
    <>
      <Menu.Item asChild>
        <Link to="/components">
          <Blocks />
          {msg("组件库")}
        </Link>
      </Menu.Item>
      <Menu.Separator />
      <Menu.RadioGroup
        value={role}
        onValueChange={(r) => selectRole(r as PreviewRole)}
      >
        <Menu.Label>{msg("模拟身份")}</Menu.Label>
        {(Object.keys(roles) as PreviewRole[]).map((r) => (
          <Menu.RadioItem key={r} value={r}>
            {roles[r]}
            <Menu.ItemIndicator>
              <Check size={16} />
            </Menu.ItemIndicator>
          </Menu.RadioItem>
        ))}
      </Menu.RadioGroup>
    </>
  );
  function content() {
    if (!title)
      return (
        <StateBlock
          state="denied"
          title={msg("当前身份无权查看该页面")}
          action={msg("返回工作台")}
          onAction={() => navigate("/workspace")}
        />
      );
    switch (path) {
      case "/workspace":
        return (
          <Workbench
            nav={nav}
            items={records}
            hidden={hidden}
            toggle={toggle}
          />
        );
      case "/components":
        return <Gallery rows={records} />;
      case "/approvals":
      case "/requests":
        return <RecordList rows={path === "/requests" ? own : records} />;
      case "/wallet":
        return (
          <div className="mn-wallet-sample">
            <WalletPanel hidden={hidden} toggle={toggle} />
          </div>
        );
      case "/services":
        return <ServiceDirectory nav={nav} query={query} onQuery={search} />;
      case "/account":
        return (
          <Panel title={msg("我的角色")}>
            <Facts
              items={[
                [msg("昵称"), users[role]],
                [msg("模拟身份"), roles[role]],
                [msg("数据来源"), msg("模拟数据")],
              ]}
            />
          </Panel>
        );
      case "/exchange":
        return (
          <Panel title={msg("兑换记录")}>
            <Facts
              items={[
                [
                  msg("巡洋舰配装"),
                  <Status key="cruiser" tone="iris">
                    {msg("待发放")}
                  </Status>,
                ],
                [
                  msg("燃料补给"),
                  <Status key="fuel" tone="mint">
                    {msg("已交付")}
                  </Status>,
                ],
              ]}
            />
          </Panel>
        );
      default:
        return (
          <Panel title={title}>
            <StateBlock
              title={msg("业务页面尚未接入")}
              state="empty"
              action={msg("返回工作台")}
              onAction={() => navigate("/workspace")}
            />
          </Panel>
        );
    }
  }
  return (
    <MemberShell
      title={title ?? msg("无权限")}
      user={{ name: users[role], avatar: "/images/home-avatar.png" }}
      nav={nav}
      actions={actions}
      accountItems={menu}
      servicePath="/services"
      badge={records.filter((r) => r.state < 2).length}
    >
      <div className="mn-page" key={role + path}>
        {content()}
      </div>
    </MemberShell>
  );
}
// Only the preview canvas scales. The application within uses the requested CSS viewport.
const viewports = new Map<string, [number, number]>([
  ["1080p", [1920, 1080]],
  ["2k", [2560, 1440]],
  ["4k", [3840, 2160]],
  ["phone", [390, 844]],
]);
const viewport = viewports.get(
  new URLSearchParams(location.search).get("size") ?? "",
);
function Canvas({ width, height }: { width: number; height: number }) {
  const ratio = () => Math.min(1, innerWidth / width, innerHeight / height);
  const [scale, resize] = useState(ratio);
  useEffect(() => {
    const change = () =>
      resize(Math.min(1, innerWidth / width, innerHeight / height));
    window.addEventListener("resize", change);
    return () => window.removeEventListener("resize", change);
  }, [width, height]);
  return (
    <div className="mn-canvas">
      <iframe
        src={"./foundation.html" + location.hash}
        title={"SeAT " + width + " × " + height}
        width={width}
        height={height}
        style={{ transform: "translate(-50%, -50%) scale(" + scale + ")" }}
      />
    </div>
  );
}

export function PreviewApp() {
  return viewport ? (
    <Canvas width={viewport[0]} height={viewport[1]} />
  ) : (
    <Preview />
  );
}

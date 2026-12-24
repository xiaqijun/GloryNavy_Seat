import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { msg } from "@/lib/i18n";
import { useSession } from "@/modules/identity";
import { frontendModules } from "./modules";
import Original, { SessionRecovery } from "./member-app";

const routes = new Set(
  frontendModules.flatMap((module) =>
    module.pages.filter((page) => page.layout !== "standalone").map((page) => page.path),
  ),
);

// Only the dual-entry build loads this module. Never construct a target from
// arbitrary paths, redirect parameters or an untrusted fragment.
export default function MemberEntry() {
  const { pathname, search } = useLocation();
  const path = pathname.toLowerCase().replace(/\/+$/, "");
  const eligible = path !== "/login";
  const session = useSession(eligible);
  const target =
    eligible && session.isSuccess && session.data.session && session.data.member_preview === true
      ? path === "/services" || routes.has(path)
        ? `/member.html#${path}${search}`
        : "/member.html#/workspace"
      : null;
  useEffect(() => {
    if (target) window.location.replace(target);
  }, [target]);

  if (target || (eligible && session.isPending))
    return <p role="status">{msg("正在检查登录状态")}</p>;
  // Mounting the other entry on error would start a new session request,
  // unmount its retry button, and repeat while the endpoint stays offline.
  if (eligible && session.isError) return <SessionRecovery session={session} />;
  return <Original />;
}

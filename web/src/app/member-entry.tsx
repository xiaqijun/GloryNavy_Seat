import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { msg } from "@/lib/i18n";
import { useSession } from "@/modules/identity";
import { frontendModules } from "./modules";
import Original from "./member-app";

const routes = new Set(
  frontendModules.flatMap((module) =>
    module.pages.filter((page) => page.layout !== "standalone").map((page) => page.path),
  ),
);

// Only the dual-entry build loads this module. Never construct a target from
// arbitrary paths, redirect parameters or an untrusted fragment.
export default function MemberEntry() {
  const { pathname, search, hash } = useLocation();
  const path = pathname.toLowerCase().replace(/\/+$/, "");
  // Keep an explicit return to the original SPA local to that visit. Do not
  // persist a preference across tabs, users or subsequent EVE callbacks.
  const [original] = useState(() => hash === "#original");
  const eligible = !original && routes.has(path);
  const session = useSession(eligible);
  const target =
    eligible && session.isSuccess && session.data.session && session.data.member_preview === true
      ? `/member.html#${path}${search}`
      : null;
  useEffect(() => {
    if (target) window.location.replace(target);
  }, [target]);

  if (target || (eligible && session.isPending))
    return <p role="status">{msg("正在检查登录状态")}</p>;
  return <Original />;
}

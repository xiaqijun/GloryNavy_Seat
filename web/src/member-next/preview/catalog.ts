import { frontendModules } from "@/app/modules";
import { selectPages } from "@/app/module-registry";
import { memberNavigation } from "../navigation";

export type PreviewRole = "admin" | "reviewer" | "member";
const enabled = frontendModules.map((m) => ({
  id: m.id,
  version: "preview",
  api_version: m.apiVersion,
}));
const pages = selectPages(frontendModules, enabled).filter(
  (p) => p.path !== "/" && p.path !== "/requests" && p.layout !== "standalone",
);
// Simulates three catalog responses. Never use these identities for real requests.
export function inSample(
  page: { permission?: string; administratorOnly?: boolean },
  role: PreviewRole,
) {
  if (page.administratorOnly && role !== "admin") return false;
  switch (page.permission) {
    case undefined:
      return true;
    case "approval.self":
      return role === "admin" || role === "reviewer";
    case "access.manage":
    case "access.members.read":
    case "eve.sync.manage":
      return role === "admin";
    default:
      return false;
  }
}
export function sampleNavigation(role: PreviewRole) {
  return memberNavigation(pages.filter((p) => inSample(p, role)));
}

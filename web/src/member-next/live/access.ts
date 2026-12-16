import type { PageDefinition } from "@/app/module-registry";
import type { AccountAccess } from "@/modules/access/api";
type Rules = Pick<
  AccountAccess,
  "administrator" | "can_manage" | "can_manage_sync"
>;
export function mayOpen(
  page: Pick<PageDefinition, "layout" | "administratorOnly" | "permission">,
  rules: Rules | undefined,
  approvals: boolean,
) {
  if (
    page.layout === "standalone" ||
    (page.administratorOnly && rules?.administrator !== true)
  )
    return false;
  switch (page.permission) {
    case undefined:
      return true;
    case "access.manage":
      return rules?.administrator === true || rules?.can_manage === true;
    case "access.members.read":
      return rules?.administrator === true;
    case "eve.sync.manage":
      return rules?.administrator === true || rules?.can_manage_sync === true;
    case "approval.self":
      return approvals;
    default:
      return false;
  }
}

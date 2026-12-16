import type { PageDefinition } from "@/app/module-registry";
import { msg } from "@/lib/i18n";
import {
  UsersRound,
  Crosshair,
  Landmark,
  Gift,
  Wrench,
  Settings2,
} from "lucide-react";

// Host applies its catalog and permission checks before supplying these pages.
export type MemberPage = Pick<
  PageDefinition,
  | "id"
  | "path"
  | "label"
  | "icon"
  | "navigation"
  | "navigationGroup"
  | "navigationOrder"
  | "navigationFooter"
>;
const groups = [
  { id: "corporation", label: msg("军团事务"), icon: UsersRound },
  { id: "operations", label: msg("作战训练"), icon: Crosshair },
  { id: "finance", label: msg("资产服务"), icon: Landmark },
  { id: "benefits", label: msg("福利兑换"), icon: Gift },
  { id: "tools", label: msg("工具"), icon: Wrench },
  { id: "administration", label: msg("系统管理"), icon: Settings2 },
] as const;

export function memberNavigation(pages: readonly MemberPage[]) {
  const byPath = new Map(pages.map((p) => [p.path, p]));
  const listed = pages
    .filter((p) => p.navigation !== false)
    .sort((a, b) => (a.navigationOrder ?? 100) - (b.navigationOrder ?? 100));
  const top = listed.filter((p) => !p.navigationGroup && !p.navigationFooter);
  const footer = listed.filter((p) => p.navigationFooter);
  const sections = groups
    .map((group) => ({
      ...group,
      items: listed.filter(
        (p) => !p.navigationFooter && p.navigationGroup === group.id,
      ),
    }))
    .filter((g) => g.items.length);
  const destination = (p: MemberPage) =>
    p.path === "/loans/operations" && byPath.has("/loans") ? "/loans" : p.path;
  return { top, footer, sections, byPath, destination };
}
export type MemberNavigation = ReturnType<typeof memberNavigation>;
export const phoneQuery =
  "(max-width: 709px), (max-width: 1024px) and (max-height: 520px) and (pointer: coarse)";

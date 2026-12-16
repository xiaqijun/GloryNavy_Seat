import { createRoot } from "react-dom/client";
import {
  ChevronRight,
  ClipboardCheck,
  ShieldCheck,
  UserRound,
  UserRoundPlus,
} from "lucide-react";
import { initializeLocale, msg } from "../src/lib/i18n";

initializeLocale();
document.querySelector("h1")!.textContent = msg("选择角色");
const roles = [
  ["member", msg("普通成员"), UserRound],
  ["officer", msg("福利专员"), ClipboardCheck],
  ["admin", msg("本站管理员"), ShieldCheck],
  ["newbie", msg("资料未填写"), UserRoundPlus],
] as const;
createRoot(document.querySelector("form")!).render(
  roles.map(([id, name, Icon]) => (
    <button type="submit" key={id} name="role" value={id}>
      <Icon aria-hidden="true" />
      <span>{name}</span>
      <ChevronRight aria-hidden="true" />
    </button>
  )),
);

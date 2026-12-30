import { Gift, Landmark, Orbit, Ship } from "lucide-react";
import { getLocale, msg } from "@/lib/i18n";
const kinds = [
  { label: msg("PVP 补损"), item: msg("狂怒者级"), icon: Ship, tone: "blue" },
  { label: msg("旗舰补贴"), item: msg("超级航母"), icon: Orbit, tone: "gold" },
  { label: msg("军团福利"), item: msg("启航礼包"), icon: Gift, tone: "iris" },
  {
    label: msg("贷款申请"),
    item: msg("到期还本"),
    icon: Landmark,
    tone: "mint",
  },
  { label: msg("PVE 补损"), item: msg("伊什塔级"), icon: Ship, tone: "plain" },
] as const;
export const labels = [msg("待审批"), msg("待发放"), msg("已处理")];

// id, applicant, business kind, amount in millions (null for an item), status
const requests = [
  [152, "北辰", 0, 185, 0],
  [125, "远星", 1, 1500, 0],
  [131, "南风", 2, null, 0],
  [24, "乌鸦", 3, 800, 0],
  [149, "流萤", 4, 260, 0],
  [145, "凌霄", 0, 224, 0],
  [124, "拾光", 1, 1200, 0],
  [201, "林舟", 2, null, 0],
  [23, "星野", 3, 2000, 0],
  [148, "云川", 4, 165, 0],
  [142, "启明", 0, 217, 0],
  [119, "临风", 1, 1350, 0],
  [199, "岚山", 2, null, 0],
  [21, "月影", 3, 320, 0],
  [140, "暮雨", 4, 221, 0],
  [144, "云舟", 4, 185, 1],
  [138, "夜莺", 0, 450, 1],
  [122, "青岚", 1, 1320, 1],
  [123, "孤帆", 2, null, 1],
  [22, "海风", 3, 150, 2],
  [136, "月白", 4, 360, 2],
  [135, "南星", 0, 245, 2],
] as const;
const dateFormat = new Intl.DateTimeFormat(getLocale(), {
  timeZone: "Asia/Shanghai",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export const examples = requests.map(([id, name, kind, amount, state], i) => {
  const value = (amount ?? 0) * 1000000;
  return {
    ...kinds[kind],
    id,
    name,
    recipient: "Pilot " + String.fromCharCode(65 + i),
    kind: String(kind),
    state,
    value,
    amount:
      amount === null
        ? msg("启航礼包") + " × 1"
        : value.toLocaleString(getLocale()) + " ISK",
    date: dateFormat.format(Date.UTC(2026, 11, 14, 6, 28) - i * 4824000),
  };
});
export type Sample = (typeof examples)[number];

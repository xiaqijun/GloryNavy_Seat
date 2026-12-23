import { msg } from "@/lib/i18n";

export const stateNames: Record<string, string> = {
  shield_vulnerable: msg("可攻击（护盾）"),
  armor_vulnerable: msg("可攻击（装甲）"),
  hull_vulnerable: msg("可攻击（结构）"),
  shield_reinforce: msg("护盾增强"),
  armor_reinforce: msg("装甲增强"),
  anchored: msg("已锚定"),
  anchoring: msg("锚定中"),
  unanchored: msg("未锚定"),
  unanchoring: msg("拆除中"),
  online: msg("在线"),
  offline: msg("离线"),
  onlining: msg("上线中"),
  reinforced: msg("增强中"),
  vulnerable: msg("可攻击"),
};

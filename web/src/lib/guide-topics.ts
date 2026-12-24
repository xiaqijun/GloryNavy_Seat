import { msg } from "./i18n";

export const guideTopics = ["chinese-corps", "frt-recruitment", "new-pilots"] as const;

export function guideTopic(page: (typeof guideTopics)[number]) {
  switch (page) {
    case "chinese-corps":
      return {
        label: msg("挑选华人军团"),
        title: msg("EVE 欧服华人军团怎么选？｜荣耀海军 Glory Navy"),
        heading: msg("欧服华人军团怎么选？"),
        description: msg("在 EVE 宁静服选华人军团，先比上线时段、语音和出勤成本。以荣耀海军为例，看看 00 舰队的玩法是否适合你。"),
      };
    case "frt-recruitment":
      return {
        label: msg("FRT 军团招募"),
        title: msg("FRT 军团招募｜在 EVE 宁静服加入荣耀海军 Glory Navy"),
        heading: msg("FRT 军团招募 · 荣耀海军"),
        description: msg("想在 EVE 宁静服加入 Fraternity.（FRT）旗下的荣耀海军？先核对军团名和缩写，再联系招募员，最后在游戏内申请。"),
      };
    case "new-pilots":
      return {
        label: msg("新人入团与出勤"),
        title: msg("EVE 新人怎么加入军团、第一次跟队？｜荣耀海军 Glory Navy"),
        heading: msg("从申请入团到首次跟队"),
        description: msg("EVE 新人加入荣耀海军，先到新人 QQ 群 674743797 联系管理员，再在宁静服向 Glory Navy 提交入团申请。收到入团确认后，就可以准备第一次跟队了。"),
      };
  }
}

import { ArrowRight } from "lucide-react";
import { getLocale, msg } from "@/lib/i18n";
import { publicPath } from "@/lib/public-paths";

type TopicPage = "chinese-corps" | "frt-recruitment" | "new-pilots";
type TopicSection = {
  title: string;
  steps?: boolean;
  items: [string, string][];
  href: string;
  link: string;
};

function topicSections(page: TopicPage): TopicSection[] {
  const locale = getLocale();
  const record = publicPath("fleet-activity", locale) + "#record";
  switch (page) {
    case "chinese-corps":
      return [
        {
          title: msg("选军团前，先问招募员三件事"),
          items: [
            [
              msg("我上线时有队可跟吗？"),
              msg(
                "报出你常玩的时区和时段。比如只在北京时间周末晚上上线，就问最近两个周末有哪些舰队、通常飞多久。",
              ),
            ],
            [
              msg("用中文听指挥够吗？"),
              msg(
                "分别问清军团小队和联盟大舰队用什么语言、在哪个语音频道集结。第一次跟队，可以先要一份常用口令。",
              ),
            ],
            [
              msg("手里的船能参战吗？"),
              msg(
                "发一套你已经能开的配装，问能担任什么位置、补一条同样的船要多少 ISK，再核对补损条件。",
              ),
            ],
          ],
          href: publicPath("new-pilots", locale),
          link: msg("看看第一次出勤要做什么"),
        },
        {
          title: msg("什么样的玩家适合荣耀海军？"),
          items: [
            [
              msg("想学 00 舰队 PVP"),
              msg(
                "荣耀海军在宁静服参与主权战、收割和反收割。没去过 00 也可以联系招募，先说明自己能开的船和想学的分工。",
              ),
            ],
            [
              msg("平时喜欢打怪或采矿"),
              msg(
                "军团有古斯塔斯异常教学和采矿活动，也希望成员愿意参加 PVP。如果只想做工业，入团前先问清参战要求。",
              ),
            ],
            [
              msg("想知道舰队有多活跃"),
              msg(
                "先比较几个完整月份，再点进 zKillboard 看参战舰型。一场会战可能产生很多击毁，单月击毁数看不出每周出队几次。",
              ),
            ],
          ],
          href: record,
          link: msg("对照六个月的公开战绩"),
        },
      ];
    case "frt-recruitment":
      return [
        {
          title: msg("申请荣耀海军，先认准军团"),
          steps: true,
          items: [
            [
              msg("核对游戏内资料"),
              msg(
                "在宁静服搜索 Glory Navy，核对军团缩写 G.N.V 和所属联盟 Fraternity.（FRT）。这份指南只介绍荣耀海军的招募流程。",
              ),
            ],
            [
              msg("联系军团招募员"),
              msg(
                "加入荣耀海军新人 QQ 群 674743797，联系群内管理员。告诉对方角色全名、常用时区和希望参加的活动。",
              ),
            ],
            [
              msg("向 Glory Navy 提交申请"),
              msg(
                "与招募员确认后，在游戏内打开军团信息提交申请。入群后仍需等待游戏内的入团确认。",
              ),
            ],
          ],
          href: publicPath("recruitment", locale),
          link: msg("查看荣耀海军入团要求"),
        },
        {
          title: msg("联系招募员时怎么说？"),
          items: [
            [
              msg("第一次去 00"),
              msg(
                "“我刚开始玩宁静服，能开护卫舰，想学抓人。第一次出勤可以跟哪支队，需要先练哪些技能？”",
              ),
            ],
            [
              msg("老玩家回归"),
              msg(
                "“我以前飞后勤，工作日北京时间晚上九点后在线。现在常用哪套后勤配装？我可以把现有配装发来核对吗？”",
              ),
            ],
            [
              msg("有多个角色"),
              msg(
                "“我打算用主角色参加 PVP，另一个角色做工业。哪些角色需要单独申请，入团后怎样绑定？”",
              ),
            ],
          ],
          href: publicPath("chinese-corps", locale),
          link: msg("比较华人军团的活动和要求"),
        },
      ];
    case "new-pilots":
      return [
        {
          title: msg("第一次集结前"),
          steps: true,
          items: [
            [
              msg("绑定实际参战的角色"),
              msg(
                "确认游戏内已加入荣耀海军，再用 EVE 账号登录 SeAT。在「我的角色」核对这次要出勤的角色，尤其是准备开小号时。",
              ),
            ],
            [
              msg("对照公告选船"),
              msg(
                "看清集结时间、星系和建制。在「舰船配置」打开对应配装，再到「技能管理」选择参战角色，核对缺少的技能和等级。",
              ),
            ],
            [
              msg("进语音，确认分工"),
              msg(
                "加入 Mumble，告诉舰队指挥（FC）你是第一次跟队。若有装备装不上，先发配装询问替代方案，再决定买什么。",
              ),
            ],
          ],
          href: publicPath("fleet-activity", locale),
          link: msg("了解不同舰队的准备工作"),
        },
        {
          title: msg("跟队时遇到问题怎么办？"),
          items: [
            [
              msg("不知道跟谁走位"),
              msg(
                "看舰队聊天置顶。公告列出火力走位和后勤走位时，按自己的分工找到对应角色。若不确定，先向 FC 确认。",
              ),
            ],
            [
              msg("途中爆船了"),
              msg(
                "先问 FC 是否需要换船归队。战后在 SeAT「舰船损失」核对角色、时间和击毁报告，按当前规则申请补损。",
              ),
            ],
            [
              msg("找不到集结分（PAP）"),
              msg(
                "打开「军团考勤」，分开查看军团 PAP 和联盟 PAP。核对月份、参战角色和同步时间，仍有遗漏就把活动名、时间和角色名发给组织者。",
              ),
            ],
          ],
          href: publicPath("recruitment", locale),
          link: msg("回顾入团流程和新人常见问题"),
        },
      ];
  }
}

export function RecruitingTopic({ page }: { page: TopicPage }) {
  return topicSections(page).map(({ title, steps, items, href, link }) => {
    const List = steps ? "ol" : "div";
    const Item = steps ? "li" : "div";
    return (
      <section key={title}>
        <h2>{title}</h2>
        <List className={steps ? "pg-steps" : undefined}>
          {items.map(([heading, text]) => (
            <Item key={heading} className={steps ? undefined : "pg-item"}>
              <h3>{heading}</h3>
              <p>{text}</p>
            </Item>
          ))}
        </List>
        <a className="pg-link" href={href}>
          {link} <ArrowRight aria-hidden size={16} />
        </a>
      </section>
    );
  });
}

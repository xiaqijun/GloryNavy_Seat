import {
  ArrowRight,
  ArrowUpRight,
  Compass,
  Languages,
  Pickaxe,
  Swords,
} from "lucide-react";
import { ThemeSwitch } from "@/components/theme-switch";
import { getLocale, msg } from "@/lib/i18n";
import { publicPath, type PublicPage } from "@/lib/public-paths";
import { compactISK, useLandingActivity } from "./landing-record";
import "./public-guide.css";

const combatSource = "https://zkillboard.com/corporation/98530802/";

function Recruitment() {
  const steps = [
    [
      msg("联系招募"),
      msg("联系群内管理员，告诉对方你的游戏角色名和想参加的活动。"),
    ],
    [
      msg("游戏申请"),
      msg("在游戏中搜索 Glory Navy，打开军团信息，提交入团申请。"),
    ],
    [
      msg("绑定常用角色"),
      msg("收到入团确认后，用 EVE 账号登录 SeAT，绑定常用角色。"),
    ],
  ];
  const questions = [
    [
      msg("没去过 00，也能加入吗？"),
      msg(
        "可以。只要你对 PVP 感兴趣，愿意跟队作战，就可以联系招募。第一次出发前，把配装发到群里，请老队员帮你看一眼。",
      ),
    ],
    [
      msg("第一次跟队要准备什么？"),
      msg(
        "先看舰队公告里的时间、集结星系和建制。按要求准备舰船和装备，上线后加入 Mumble 听指挥。现实中不方便时，提前和队友说明。",
      ),
    ],
    [
      msg("爆船后怎么申请补损？"),
      msg(
        "在 SeAT 的「舰船损失」里找到对应的击毁报告，核对舰船与时间后提交。可申请的损失和补损金额以站内当前规则为准。",
      ),
    ],
    [
      msg("军团对成员有哪些要求？"),
      msg(
        "诚实守信，尊重队友和对手。禁止脚本、外挂和通过非官方渠道购买 ISK、PLEX 或技能点。",
      ),
    ],
  ];

  return (
    <>
      <section>
        <h2>{msg("怎样申请入团？")}</h2>
        <ol className="pg-steps">
          {steps.map(([title, text]) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
        <a
          className="pg-link"
          href="https://kook.vip/h9CYhU"
          target="_blank"
          rel="noopener noreferrer"
        >
          {msg("加入 KOOK 社区")} <ArrowUpRight aria-hidden size={16} />
        </a>
      </section>
      <section>
        <h2>{msg("新人常见问题")}</h2>
        {questions.map(([question, answer]) => (
          <div key={question} className="pg-item">
            <h3>{question}</h3>
            <p>{answer}</p>
          </div>
        ))}
        <a className="pg-link" href={publicPath("home", getLocale()) + "#join"}>
          {msg("查看完整入团要求")} <ArrowRight aria-hidden size={16} />
        </a>
      </section>
    </>
  );
}

function CombatRecord() {
  const { activity } = useLandingActivity();
  const combat = activity.data?.combat;
  const locale = getLocale();

  return (
    <section id="record" aria-labelledby="record-title">
      <h2 id="record-title">{msg("近六个月公开战绩")}</h2>
      <p>
        {msg(
          "按 UTC 月统计军团参与的击毁，含尚未结束的本月。目标价值由 zKillboard 估算。",
        )}
      </p>
      {combat && (
        <>
          <table aria-labelledby="record-title">
            <thead>
              <tr>
                <th scope="col">{msg("月份（UTC）")}</th>
                <th scope="col">{msg("参与击毁")}</th>
                <th scope="col">{msg("目标估值")} (ISK)</th>
              </tr>
            </thead>
            <tbody>
              {combat.months
                .slice()
                .reverse()
                .map(({ month, kills, value }) => (
                  <tr key={month}>
                    <th scope="row">
                      <time dateTime={month}>{month}</time>
                    </th>
                    <td>{kills?.toLocaleString(locale) ?? "—"}</td>
                    <td>{value === null ? "—" : compactISK(value)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="pg-date">
            <time dateTime={combat.updated_at}>
              {msg(
                "上次更新 {0}",
                new Date(combat.updated_at).toLocaleString(locale, {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: "UTC",
                }),
              )}{" "}
              UTC
            </time>
          </p>
        </>
      )}
      {(activity.isError ||
        (!activity.isPending && !combat) ||
        combat?.stale) && (
        <div className="pg-warning" role="status">
          {combat ? msg("最近可用快照") : msg("公开战绩暂不可用")}
          <button
            type="button"
            className="pg-link"
            disabled={activity.isFetching}
            onClick={() => void activity.refetch()}
          >
            {msg("重试")}
          </button>
        </div>
      )}
    </section>
  );
}

function FleetActivity() {
  const home = publicPath("home", getLocale());
  const activities = [
    {
      icon: Swords,
      title: msg("PVP 舰队"),
      link: "#fleet",
      text: msg(
        "参加收割、堵门或反收割。出发前核对舰队建制，在 Mumble 听指挥报目标和走位。",
      ),
    },
    {
      icon: Compass,
      title: msg("PVE 教学"),
      link: "?activity=pve#fleet",
      text: msg(
        "跟队挑战古斯塔斯异常和死亡空间。先请老队员检查配装，再练习控制距离和安全撤离。",
      ),
    },
    {
      icon: Pickaxe,
      title: msg("工业生产"),
      link: "?activity=industry#fleet",
      text: msg(
        "开采月矿、冰矿和异常矿，为舰队备料。加入矿队前，确认矿种、舰船和交矿地点。",
      ),
    },
  ];
  return (
    <>
      <section>
        <h2>{msg("跟队前的准备")}</h2>
        {activities.map(({ icon: Icon, title, link, text }) => (
          <div className="pg-item pg-op" key={link}>
            <Icon aria-hidden size={21} />
            <h3>
              <a className="pg-link" href={home + link}>
                {title} <ArrowRight aria-hidden size={16} />
              </a>
            </h3>
            <p>{text}</p>
          </div>
        ))}
      </section>
      <CombatRecord />
      <section className="pg-history">
        <h2>{msg("历史集结")}</h2>
        <div>
          <h3>
            <time dateTime="2016">2016</time>
          </h3>
          <p>
            {msg(
              "荣耀海军在晨曦服成立，参与 00 主权争夺。此后曾有 80 多名军团成员集结成一支「小马队」。",
            )}
          </p>
        </div>
        <div>
          <h3>
            <time dateTime="2021-08">{msg("2021 年 8 月")}</time>
          </h3>
          <p>
            {msg(
              "老队员在宁静服重建荣耀海军，继续组织 PVP 舰队，并为新舰长提供实战指导。",
            )}
          </p>
        </div>
      </section>
    </>
  );
}

export function PublicGuide({ page }: { page: Exclude<PublicPage, "home"> }) {
  const locale = getLocale();
  const alternate = locale === "en" ? "zh-CN" : "en";
  const recruiting = page === "recruitment";
  const home = publicPath("home", locale);
  return (
    <div className="public-guide">
      <a className="skip-link" href="#main">
        {msg("跳转到主要内容")}
      </a>
      <header>
        <div className="pg-width pg-bar">
          <a
            className="pg-brand"
            href={home}
            aria-label={msg("GloryNavy 首页")}
          >
            <img
              src="/images/glory-navy-logo.png"
              width="40"
              height="40"
              alt=""
            />
            <span lang="en">Glory Navy</span>
          </a>
          <nav aria-label={msg("军团介绍导航")}>
            <a href={home}>{msg("首页")}</a>
            <a
              href={publicPath("recruitment", locale)}
              aria-current={recruiting ? "page" : undefined}
            >
              {msg("入团指南")}
            </a>
            <a
              href={publicPath("fleet-activity", locale)}
              aria-current={recruiting ? undefined : "page"}
            >
              {msg("舰队战绩")}
            </a>
          </nav>
          <div className="pg-preferences">
            <ThemeSwitch />
            <a
              href={publicPath(page, alternate)}
              hrefLang={alternate}
              lang={alternate}
            >
              <Languages size={17} aria-hidden />
              {alternate === "en" ? "English" : "中文"}
            </a>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <div className="pg-hero" data-page={page}>
          <div className="pg-width">
            <h1>{recruiting ? msg("加入荣耀海军") : msg("舰队活动与战绩")}</h1>
            <p>
              {recruiting
                ? msg(
                    "荣耀海军（Glory Navy）是 EVE Online 宁静服（欧服）的华人军团。我们在 00 地区参加主权战，也带新人熟悉舰队作战。",
                  )
                : msg(
                    "从小队出击到旗舰会战，荣耀海军的舰队活跃在 EVE Online 宁静服的 00 地区。",
                  )}
            </p>
            {recruiting ? (
              <div className="pg-contact">
                {msg("QQ 招募群")} <strong>674743797</strong>
              </div>
            ) : (
              <a
                className="pg-source"
                href={combatSource}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={"zKillboard · " + msg("查看军团战绩")}
              >
                zKillboard <ArrowUpRight size={17} aria-hidden />
              </a>
            )}
          </div>
        </div>
        <div className="pg-width pg-body">
          {recruiting ? <Recruitment /> : <FleetActivity />}
        </div>
      </main>
      <footer>
        <div className="pg-width">
          <a
            href={publicPath(
              recruiting ? "fleet-activity" : "recruitment",
              locale,
            )}
          >
            {recruiting ? msg("查看军团活动") : msg("加入荣耀海军")}{" "}
            <ArrowRight aria-hidden size={17} />
          </a>
          <p>
            {msg(
              "EVE Online 玩家军团网站。EVE Online 及官方舰船素材归 CCP 所有。",
            )}
          </p>
        </div>
      </footer>
    </div>
  );
}

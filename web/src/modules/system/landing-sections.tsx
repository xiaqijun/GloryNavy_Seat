import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  RefreshCw,
  UsersRound,
  Crosshair,
  Gem,
  Navigation,
  Headset,
  ShieldCheck,
  PackageOpen,
  Swords,
  Compass,
  Pickaxe,
} from "lucide-react";
import { msg, getLocale } from "@/lib/i18n";
import { getPublicCorporation } from "./public-corporation-api";
import { compactISK, type LandingActivity } from "./landing-record";

export function PublicStrength({ activity, now, combat, dated }: LandingActivity) {
  const query = useQuery({
    queryKey: ["public", "corporation"],
    queryFn: ({ signal }) => getPublicCorporation(signal),
    staleTime: 300_000,
    refetchInterval: 300_000,
    retry: 1,
  });
  const data = query.data;
  const retryActivity = activity.isError || (!activity.isPending && (!activity.data?.combat || activity.data.combat.stale));
  const current = dated ? combat?.months.at(-1) : combat?.months.find(
    (m) => m.month === now.toISOString().slice(0, 7),
  );
  const icons = [UsersRound, Crosshair, Gem];
  const stats = [
    [
      data ? data.member_count.toLocaleString(getLocale()) : "—",
      msg("军团角色"),
    ],
    [current?.kills?.toLocaleString(getLocale()) ?? "—",
      dated && current ? msg("{0} 击毁", current.month) : msg("本月击毁")],
    [
      current?.value != null ? compactISK(current.value) : "—",
      msg("击毁价值"),
    ],
  ];
  return (
    <div className="landing-strength" aria-labelledby="stats-title">
      <div className="landing-strength-heading">
        <h3 id="stats-title" className="sr-only">
          {msg("军团实力")}
          {dated && combat && (
            <time dateTime={combat.updated_at}>
              {" "}{msg("上次更新 {0}", new Date(combat.updated_at).toISOString().slice(0, 16).replace("T", " "))} UTC
            </time>
          )}
        </h3>
        <a
          className="landing-text-link"
          href="https://zkillboard.com/corporation/98530802/"
          target="_blank"
          rel="noopener noreferrer"
        >
          {msg("查看公开战绩")}
          <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      </div>
      <dl
        className="landing-stats"
        aria-busy={query.isPending || activity.isPending}
      >
        {stats.map(([value, label], index) => {
          const Icon = icons[index];
          return (
            <div key={label} className="landing-stat">
              <dt>
                <Icon size={17} aria-hidden="true" />
                {label}
              </dt>
              <dd>
                {value}
                {index === 2 && value !== "—" && <small> ISK</small>}
              </dd>
            </div>
          );
        })}
      </dl>
      <div className="landing-data-footer">
        {query.isError && <span role="status">{msg("公开资料暂不可用")}</span>}
        {!activity.isPending && !combat && (
          <span role="status">{msg("公开战绩暂不可用")}</span>
        )}
        {(data?.stale || (dated && !activity.isPending)) && (
          <span role="status">{msg("最近可用快照")}</span>
        )}
        {(query.isError || retryActivity) && (
          <button
            type="button"
            className="landing-data-retry"
            disabled={
              (query.isError && query.isFetching) ||
              (retryActivity && activity.isFetching)
            }
            onClick={() => {
              if (query.isError) void query.refetch();
              if (retryActivity) void activity.refetch();
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {msg("重试")}
          </button>
        )}
      </div>
    </div>
  );
}

const operations = [
  {
    icon: Swords,
    title: "PVP 舰队",
    text: "从小队收割、堵门、反收割到旗舰会战，跟随军团 FC 出征，在实战中磨合。",
    tip: "出发前先看舰队公告，确认集结星系和建制，再上 Mumble 听指挥。",
    art: "/images/home-nyx.png",
    ship: "夜神级",
    designation: "Nyx",
  },
  {
    icon: Compass,
    title: "PVE 教学",
    text: "跟随教学舰队挑战古斯塔斯异常与死亡空间，学习配装、走位和脱离时机。",
    tip: "第一次进死亡空间？把配装发到群里，让老队员帮你看一眼。",
    art: "/images/home-machariel.png",
    ship: "马克瑞级",
    designation: "Machariel",
  },
  {
    icon: Pickaxe,
    title: "工业生产",
    text: "加入军团的「大鱼」矿队，开采月矿、冰矿和异常矿，为舰队生产备料。",
    tip: "加入矿队前，先问清要采哪种矿、驾驶哪条船、在哪儿交矿。",
    art: "/images/home-rorqual.png",
    ship: "长须鲸级",
    designation: "Rorqual",
  },
] as const;

const services = [
  {
    icon: Headset,
    title: "新人帮助",
    text: "从第一条船的配装到第一次跟队，老玩家在群内答疑，提供一对一指导。",
  },
  {
    icon: ShieldCheck,
    title: "补损与福利",
    text: "在 SeAT 申请舰船补损、成长福利与旗舰补贴，随时查看办理进度。",
  },
  {
    icon: PackageOpen,
    title: "PAP 与奖励",
    text: "参加军团活动积累 PAP，结算成果壳币，兑换舰船、装备和物资。",
  },
] as const;

const sectors = ["pvp", "pve", "industry"];

export function FleetChapters({
  variant = "fleet",
}: {
  variant?: "fleet" | "support";
}) {
  const [selected, setSelected] = useState(0);
  const { search } = useLocation();
  const navigate = useNavigate();
  // The static HTML always starts on PvP. Read the shared selection after
  // hydration and whenever browser history changes.
  useEffect(() => {
    if (variant === "support") return;
    const value = new URLSearchParams(search).get("activity") ?? "";
    setSelected(Math.max(0, sectors.indexOf(value)));
  }, [search, variant]);
  const selectActivity = (index: number) => {
    if (selected === index) return;
    const params = new URLSearchParams(search);
    if (index === 0) params.delete("activity");
    else params.set("activity", sectors[index]);
    void navigate({ search: params.toString(), hash: "#fleet" }, { preventScrollReset: true });
  };
  const operation = operations[selected];
  if (variant === "support") {
    return (
      <section
        id="support"
        className="landing-page landing-support"
        aria-labelledby="support-title"
      >
        <div className="landing-width landing-page-content">
          <span className="landing-kicker" aria-hidden="true">
            Member support
          </span>
          <h2 id="support-title">{msg("成员保障")}</h2>
          <div className="landing-services">
            {services.map(({ icon: Icon, title, text }) => (
              <article className="landing-activity" key={title}>
                <div className="landing-support-art" aria-hidden="true" />
                <div className="landing-service-copy">
                  <h3>
                    <Icon size={23} aria-hidden="true" />
                    {msg(title)}
                  </h3>
                  <p>{msg(text)}</p>
                </div>
              </article>
            ))}
          </div>
          <p className="landing-policy">
            {msg("福利条件与额度以站内当前规则为准。")}
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      id="fleet"
      data-sector={sectors[selected]}
      className="landing-page landing-activities"
      aria-labelledby="fleet-title"
    >
      <div className="landing-width landing-page-content">
        <div className="landing-operation-heading">
          <span className="landing-kicker" aria-hidden="true">
            Fleet operations
          </span>
          <h2 id="fleet-title">{msg("军团活动")}</h2>
        </div>
        <div
          className="landing-choices"
          role="group"
          aria-labelledby="fleet-title"
        >
          {operations.map(({ icon: Icon, title }, index) => (
            <button
              type="button"
              className="landing-activity"
              key={title}
              aria-pressed={selected === index}
              aria-controls="operation-preview"
              onClick={() => selectActivity(index)}
            >
              <Icon size={20} aria-hidden="true" />
              {msg(title)}
            </button>
          ))}
        </div>
        <figure id="operation-preview" className="landing-hero-stage">
          <div className="landing-operation-art">
            <span className="landing-ship-id" aria-hidden="true">
              <i />{msg(operation.ship)}<span lang="en">{operation.designation}</span>
            </span>
            {operations.map(({ art, ship }, index) => (
              <img
                key={art}
                data-selected={index === selected}
                alt={msg(ship)}
                aria-hidden={index !== selected}
                src={art}
                loading={index === 0 ? "eager" : "lazy"}
                fetchPriority="low"
              />
            ))}
          </div>
          <figcaption aria-live="polite" aria-atomic="true">
            {operations.map(({ title, text }, index) => (
              <p className="landing-operation-summary" key={title} data-selected={selected === index}>
                <strong className="landing-static">{msg(title)}</strong>
                {msg(text)}
              </p>
            ))}
            <div className="landing-briefing">
              <strong><Navigation size={16} aria-hidden="true" />{msg("出发准备")}</strong>
              <p>{msg(operation.tip)}</p>
            </div>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

export function JoiningSteps() {
  return (
    <section className="landing-steps" aria-labelledby="steps-title">
      <h2 id="steps-title" className="sr-only">
        {msg("你的下一步")}
      </h2>
      <ol>
        {[
          ["01", "联系招募", "加入 QQ 招募群，联系群内管理员。"],
          ["02", "游戏申请", "在游戏中搜索 Glory Navy，提交入团申请。"],
          ["03", "绑定角色", "入团后用 EVE 登录 SeAT，绑定常用角色。"],
        ].map(([num, title, text]) => (
          <li key={num} className="landing-reveal">
            <span aria-hidden="true">{num}</span>
            <h3>{msg(title)}</h3>
            <p>{msg(text)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

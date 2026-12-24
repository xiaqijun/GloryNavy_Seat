import { Button } from "../../ui";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  Printer,
  ArrowRight,
  UserRound,
  Compass,
  Wallet,
  Files,
  GraduationCap,
  Orbit,
  ShieldCheck,
  Gift,
  Coins,
  Landmark,
  Truck,
  Boxes,
  Mail,
  MessageSquarePlus,
  ClipboardCheck,
  Settings2,
  CircleHelp,
  type LucideIcon,
  BookOpen,
} from "lucide-react";
import { msg, getLocale } from "@/lib/i18n";
import guide from "@/modules/system/help-content.json";
import { IconAction } from "@/components/ui/icon-action";
import type { MemberNavigation } from "../../navigation";
import { moveFocus } from "../../keyboard";
import { SearchBox, StateBlock } from "../../ui";
import { useBusinessParams } from "../operations/params";
import { useCompact } from "../corporation/hooks";
import { matchGuide } from "./rules";
import "./guide.css";

const topicIcons: Record<string, LucideIcon> = {
  account: UserRound,
  navigation: Compass,
  wallet: Wallet,
  contracts: Files,
  training: GraduationCap,
  pap: Orbit,
  losses: ShieldCheck,
  welfare: Gift,
  exchange: Coins,
  loans: Landmark,
  courier: Truck,
  tools: Boxes,
  mail: Mail,
  feedback: MessageSquarePlus,
  officers: ClipboardCheck,
  administration: Settings2,
  faq: CircleHelp,
};
const relatedTopics: Record<string, string[]> = {
  account: ["mail", "navigation", "feedback"],
  navigation: ["account", "wallet", "contracts"],
  wallet: ["contracts", "pap", "exchange"],
  contracts: ["exchange", "courier", "welfare"],
  training: ["losses", "pap"],
  pap: ["exchange", "wallet"],
  losses: ["welfare", "contracts"],
  welfare: ["contracts", "exchange"],
  exchange: ["pap", "contracts"],
  loans: ["contracts", "wallet"],
  courier: ["tools", "contracts"],
  tools: ["courier", "training"],
  mail: ["account", "feedback"],
  feedback: ["mail", "faq"],
  officers: ["exchange", "contracts"],
  administration: ["officers", "mail"],
  faq: ["account", "feedback"],
};
const faq = guide.articles.find((item) => item.id === "faq")?.questions ?? [];
const byTopic = new Map(guide.articles.map((item) => [item.id, item]));

function highlighted(text: string, query: string) {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return text;
  const pattern = words
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  return text
    .split(new RegExp("(" + pattern + ")", "gi"))
    .map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

export default function Guide({ nav }: { nav: MemberNavigation }) {
  const { params, patch } = useBusinessParams();
  const compact = useCompact();
  const keyword = params.get("q") || "";
  const results = matchGuide(guide.articles, keyword, msg);
  const requested = guide.articles.find((a) => a.id === params.get("topic"));
  const current = requested ?? results[0]?.article ?? guide.articles[0];
  const show = !!requested || !compact;
  const heading = useRef<HTMLHeadingElement>(null);
  const last = useRef<HTMLButtonElement | null>(null);
  const links = current.links.filter((l) => nav.byPath.has(l.path));
  const related = (relatedTopics[current.id] ?? []).flatMap(
    (key) => byTopic.get(key) ?? [],
  );
  const questions = current.questions.length
    ? current.questions
    : faq.filter((entry) => entry.topics?.includes(current.id)).slice(0, 2);
  const answers = questions.map((q) => (
    <details
      key={q.title}
      open={
        keyword.trim() &&
        msg(q.answer).toLowerCase().includes(keyword.trim().toLowerCase())
          ? true
          : undefined
      }
    >
      <summary>{highlighted(msg(q.title), keyword)}</summary>
      <p>{highlighted(msg(q.answer), keyword)}</p>
    </details>
  ));
  useEffect(() => {
    if (requested) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.closest("article")?.scrollTo(0, 0);
      if (compact) window.scrollTo(0, 0);
    } else if (compact && last.current) {
      last.current.focus({ preventScroll: true });
      last.current.scrollIntoView({ block: "nearest" });
      last.current = null;
    }
  }, [requested, compact]);
  return (
    <div className="ms-guide" data-open={!!requested}>
      <aside className="mn-card">
        <div className="ms-filter-row">
          <SearchBox
            label={msg("搜索主题、操作或问题")}
            value={keyword}
            onChange={(q) => patch({ q, topic: "" }, true)}
          />
          <small role="status">{msg("{0} 篇", results.length)}</small>
        </div>
        <nav
          aria-label={msg("帮助目录")}
          onKeyDown={(event) => moveFocus(event, "button")}
        >
          {guide.groups.map((group) => {
            const choices = results.filter(
              ({ article }) => article.group === group,
            );
            return (
              !!choices.length && (
                <section key={group}>
                  <h3>{msg(group)}</h3>
                  {choices.map(({ article, excerpt }) => {
                    const Icon = topicIcons[article.id] ?? BookOpen;
                    return (
                      <button
                        key={article.id}
                        type="button"
                        aria-current={
                          show && current === article ? "page" : undefined
                        }
                        onClick={(e) => {
                          last.current = e.currentTarget;
                          patch({ topic: article.id });
                        }}
                      >
                        <Icon size={17} aria-hidden="true" />
                        <span>
                          {highlighted(msg(article.title), keyword)}
                          {keyword.trim() && (
                            <small>{highlighted(excerpt, keyword)}</small>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </section>
              )
            );
          })}
          {!results.length && (
            <StateBlock
              state="empty"
              title={msg("没有匹配的主题")}
              action={msg("清空搜索")}
              onAction={() => patch({ q: "", topic: "" }, true)}
            />
          )}
        </nav>
      </aside>
      {show && (!!results.length || !!requested) && (
        <article className="mn-card">
          <header>
            {compact && (
              <IconAction
                label={msg("返回目录")}
                onClick={() => patch({ topic: "" }, true)}
              >
                <ArrowLeft />
              </IconAction>
            )}
            <div>
              <small>
                {msg(current.group)} ·{" "}
                <time dateTime={guide.updated}>
                  {new Date(guide.updated + "T00:00:00").toLocaleDateString(
                    getLocale(),
                  )}
                </time>
              </small>
              <h2 tabIndex={-1} ref={heading}>
                {highlighted(msg(current.title), keyword)}
              </h2>
            </div>
            <Button
              variant="outline"
              aria-label={msg("打印本节")}
              onClick={() => window.print()}
            >
              <Printer />
              <span>{msg("打印")}</span>
            </Button>
          </header>
          <p>{highlighted(msg(current.summary), keyword)}</p>
          <div className="ms-reading" key={current.id}>
            <div>
              {!!current.questions.length && answers}
              {current.sections.map((s) => (
                <section key={s.title}>
                  <h3>{highlighted(msg(s.title), keyword)}</h3>
                  <ol>
                    {s.steps.map((t) => (
                      <li key={t}>
                        <div>{highlighted(msg(t), keyword)}</div>
                      </li>
                    ))}
                  </ol>
                  {!!s.notes.length && (
                    <ul>
                      {s.notes.map((t) => (
                        <li key={t}>{highlighted(msg(t), keyword)}</li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
            <aside>
              {!!links.length && (
                <section>
                  <h3>{msg("办理入口")}</h3>
                  {links.map((link) => (
                    <Link key={link.path} to={link.path} className="mn-link">
                      {msg(link.label)}
                      <ArrowUpRight size={16} />
                    </Link>
                  ))}
                </section>
              )}
              {!current.questions.length && answers.length > 0 && (
                <section>
                  <h3>{msg("常见问题")}</h3>
                  {answers}
                </section>
              )}
              {related.length > 0 && (
                <section className="ms-related">
                  <h3>{msg("相关主题")}</h3>
                  {related.map((a) => (
                    <Button
                      variant="link"
                      type="button"
                      key={a.id}
                      className="mn-link"
                      onClick={() => patch({ topic: a.id, q: "" })}
                    >
                      {msg(a.title)}
                      <ArrowRight size={15} />
                    </Button>
                  ))}
                </section>
              )}
            </aside>
          </div>
        </article>
      )}
    </div>
  );
}

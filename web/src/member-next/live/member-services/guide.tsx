import { Button } from "../../ui";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  Printer,
  ChevronRight,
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
        <SearchBox
          label={msg("搜索帮助")}
          value={keyword}
          onChange={(q) => patch({ q, topic: "" }, true)}
        />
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
                  {choices.map(({ article, excerpt }) => (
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
                      <BookOpen size={16} aria-hidden="true" />
                      <span>
                        {msg(article.title)}
                        {keyword.trim() && <small>{excerpt}</small>}
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  ))}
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
            <h2 tabIndex={-1} ref={heading}>
              {msg(current.title)}
            </h2>
            <IconAction label={msg("打印本节")} onClick={() => window.print()}>
              <Printer />
            </IconAction>
          </header>
          <p>{msg(current.summary)}</p>
          <div className="ms-reading">
            <div>
              {current.sections.map((s) => (
                <section key={s.title}>
                  <h3>{msg(s.title)}</h3>
                  <ol>
                    {s.steps.map((t) => (
                      <li key={t}>{msg(t)}</li>
                    ))}
                  </ol>
                  {!!s.notes.length && (
                    <ul>
                      {s.notes.map((t) => (
                        <li key={t}>{msg(t)}</li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
              <time dateTime={guide.updated}>
                {msg("更新时间")} ·{" "}
                {new Date(guide.updated + "T00:00:00").toLocaleDateString(
                  getLocale(),
                )}
              </time>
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
              {!!current.questions.length && (
                <section>
                  <h3>{msg("常见问题")}</h3>
                  {current.questions.map((q) => (
                    <details key={q.title}>
                      <summary>{msg(q.title)}</summary>
                      <p>{msg(q.answer)}</p>
                    </details>
                  ))}
                </section>
              )}
              <section className="ms-related">
                <h3>{msg("相关主题")}</h3>
                {guide.articles
                  .filter((a) => a !== current && a.group === current.group)
                  .slice(0, 4)
                  .map((a) => (
                    <Button
                      variant="link"
                      type="button"
                      key={a.id}
                      className="mn-link"
                      onClick={() => patch({ topic: a.id, q: "" })}
                    >
                      {msg(a.title)}
                      <ChevronRight size={15} />
                    </Button>
                  ))}
              </section>
            </aside>
          </div>
        </article>
      )}
    </div>
  );
}

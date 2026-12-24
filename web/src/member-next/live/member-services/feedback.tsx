import { useState, useRef, useEffect, type ComponentProps } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Plus,
  Bug,
  Lightbulb,
  Paperclip,
  Settings2,
} from "lucide-react";
import type { Session } from "@/modules/identity/api";
import { Compose, Thread } from "@/modules/feedback/page";
import { RewardSettings } from "@/modules/feedback/rewards";
import * as api from "@/modules/feedback/api";
import { getLocale, msg } from "@/lib/i18n";
import { IconAction } from "@/components/ui/icon-action";
import {
  Button,
  SearchBox,
  Status,
  Select,
  StateBlock,
  Segments,
  type Modal,
} from "../../ui";
import { Failure, Refresh } from "../shared";
import { useBusinessParams } from "../operations/params";
import { Paging } from "../operations/common";
import { Split } from "../corporation/split";
import { useCompact } from "../corporation/hooks";
import "../corporation/corporation.css";
import "./feedback.css";

const statuses: Record<api.Status, string> = {
  submitted: msg("待处理"),
  accepted: msg("已采纳"),
  in_progress: msg("处理中"),
  awaiting_confirmation: msg("待确认"),
  resolved: msg("已完成"),
  closed: msg("已关闭"),
  withdrawn: msg("已撤销"),
};
const kinds: Record<api.Kind, string> = {
  bug: msg("BUG 反馈"),
  feature: msg("功能需求"),
};

function TicketPanel({
  title,
  close,
  busy,
  children,
  footer,
}: ComponentProps<typeof Modal>) {
  const article = useRef<HTMLElement>(null);
  const compact = useCompact();
  useEffect(() => {
    if (compact) {
      article.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } else article.current?.parentElement?.scrollTo(0, 0);
  }, [compact, title]);
  return (
    <article
      tabIndex={-1}
      ref={article}
      className="mn-card ms-ticket"
      aria-label={title}
      aria-busy={busy}
    >
      <header className="mn-row">
        {compact && (
          <IconAction label={msg("返回列表")} disabled={busy} onClick={close}>
            <ArrowLeft />
          </IconAction>
        )}
        <h2>{title}</h2>
      </header>
      <div className="ms-thread-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </article>
  );
}
export default function Feedback({ session }: { session: Session }) {
  const { user_id: user, csrf_token: csrf } = session;
  const qc = useQueryClient();
  const { params, patch } = useBusinessParams();
  const [scope, setScope] = useState("mine"),
    [kind, setKind] = useState(""),
    [status, setStatus] = useState(""),
    [pages, setPages] = useState([""]);
  const [dialog, setDialog] = useState<"compose" | "settings">();
  const [keyword, setKeyword] = useState("");
  const compact = useCompact();
  const before = pages.at(-1) ?? "";
  const q = useQuery({
    queryKey: ["feedback", "list", user, scope, kind, status, before],
    queryFn: ({ signal }) => api.list(scope, kind, status, before, signal),
  });
  const admin = q.isSuccess && q.data.administrator;
  const records =
    q.isSuccess && (scope === "mine" || admin) ? q.data.tickets : [];
  const words = keyword
    .trim()
    .normalize("NFKC")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const rows = words.length
    ? records.filter((t) => {
        const haystack = [t.title, "#" + t.id, t.author_name]
          .join(" ")
          .normalize("NFKC")
          .toLowerCase();
        return words.every((word) => haystack.includes(word));
      })
    : records;
  const id = params.get("ticket") ?? "";
  const ticket = /^[1-9]\d*$/.test(id)
    ? id
    : compact
      ? ""
      : (rows[0]?.id ?? "");
  const detail = useQuery({
    queryKey: ["feedback", "detail", user, ticket],
    queryFn: ({ signal }) => api.detail(ticket, signal),
    enabled: !!ticket,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["feedback"] });
  const close = () => patch({ ticket: "" }, true);
  const reset = () => {
    close();
    setKeyword("");
    setPages([""]);
  };
  const clear = () => {
    setScope("mine");
    setKind("");
    setStatus("");
    reset();
  };
  const filtering = !!kind || !!status || scope === "all" || !!words.length;
  return (
    <div className="co-root ms-feedback" data-open={!!ticket}>
      <div className="mn-tools">
        {admin && (
          <Segments
            label={msg("反馈范围")}
            items={[
              { id: "all", label: msg("全部反馈") },
              { id: "mine", label: msg("我的反馈") },
            ]}
            value={scope}
            onChange={(v) => {
              setScope(v);
              reset();
            }}
          />
        )}
        <Select
          label={msg("反馈类型")}
          value={kind}
          onValueChange={(v) => {
            setKind(v);
            reset();
          }}
          options={[
            { value: "", label: msg("全部类型") },
            ...Object.entries(kinds).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
        />
        <Select
          label={msg("处理状态")}
          value={status}
          onValueChange={(v) => {
            setStatus(v);
            reset();
          }}
          options={[
            { value: "", label: msg("全部状态") },
            ...Object.entries(statuses).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
        />
        <div className="ms-feedback-actions">
          <Refresh
            pending={q.isFetching || detail.isFetching}
            onClick={() => void refresh()}
          />
          <Button onClick={() => setDialog("compose")}>
            <Plus />
            {msg("提交反馈")}
          </Button>
          {admin && (
            <Button variant="outline" onClick={() => setDialog("settings")}>
              <Settings2 />
              {msg("奖励设置")}
            </Button>
          )}
        </div>
      </div>
      <Split
        kind="feedback"
        selected={!!ticket}
        list={
          <div className="mn-card co-directory">
            <div className="ms-filter-row">
              <SearchBox
                label={msg("本页搜索标题、编号或成员")}
                value={keyword}
                onChange={(value) => {
                  setKeyword(value);
                  if (id) close();
                }}
              />
              {q.isSuccess && (
                <small role="status">{msg("{0} 条", rows.length)}</small>
              )}
            </div>
            <div
              className="co-list-scroll"
              key={scope + kind + status + before + keyword}
            >
              {q.isError ? (
                <>
                  <Failure error={q.error} retry={() => void q.refetch()} />
                  {filtering && (
                    <Button variant="outline" onClick={clear}>
                      {msg("重置筛选")}
                    </Button>
                  )}
                </>
              ) : q.isPending ? (
                <StateBlock state="loading" title={msg("正在读取")} />
              ) : !rows.length ? (
                <StateBlock
                  state="empty"
                  title={
                    words.length ? msg("本页没有匹配的反馈") : msg("暂无反馈")
                  }
                  action={filtering ? msg("重置筛选") : msg("提交反馈")}
                  onAction={filtering ? clear : () => setDialog("compose")}
                />
              ) : (
                rows.map((t) => {
                  const Icon = t.kind === "bug" ? Bug : Lightbulb;
                  return (
                    <button
                      className="ms-subject"
                      data-split-row={t.id}
                      type="button"
                      key={t.id}
                      aria-current={ticket === t.id ? "true" : undefined}
                      onClick={() => patch({ ticket: t.id })}
                    >
                      <span
                        className="ms-ticket-kind"
                        data-kind={t.kind}
                        title={kinds[t.kind]}
                      >
                        <Icon size={19} aria-hidden="true" />
                        <span className="sr-only">{kinds[t.kind]}</span>
                      </span>
                      <span className="ms-ticket-label">
                        <strong>{t.title}</strong>
                        <small>
                          #{t.id} · {t.author_name} ·{" "}
                          {new Date(t.updated_at).toLocaleString(getLocale(), {
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {!!t.images?.length && (
                            <Paperclip size={14} aria-label={msg("截图")} />
                          )}
                        </small>
                      </span>
                      <Status
                        tone={
                          t.status === "resolved"
                            ? "mint"
                            : t.status === "awaiting_confirmation"
                              ? "gold"
                              : t.status === "in_progress"
                                ? "blue"
                                : "plain"
                        }
                      >
                        {statuses[t.status]}
                      </Status>
                    </button>
                  );
                })
              )}
            </div>
            {q.isSuccess && (
              <Paging
                older={
                  q.data.next_before
                    ? () => {
                        close();
                        setKeyword("");
                        setPages([...pages, q.data.next_before]);
                      }
                    : undefined
                }
                newer={
                  pages.length > 1
                    ? () => {
                        close();
                        setKeyword("");
                        setPages(pages.slice(0, -1));
                      }
                    : undefined
                }
              />
            )}
          </div>
        }
        details={
          ticket ? (
            <Thread
              frame={TicketPanel}
              key={ticket}
              id={ticket}
              data={detail.isSuccess ? detail.data : undefined}
              error={detail.isError ? detail.error.message : undefined}
              retry={() => void detail.refetch()}
              user={user}
              csrf={csrf}
              updated={refresh}
              close={close}
            />
          ) : !compact && q.isSuccess ? (
            <section className="mn-card mt-empty-thread">
              <StateBlock state="empty" title={msg("反馈详情")} />
            </section>
          ) : null
        }
      />
      {dialog === "compose" && (
        <Compose
          csrf={csrf}
          close={() => setDialog(undefined)}
          done={(t) => {
            setDialog(undefined);
            setKeyword("");
            setScope("mine");
            setKind("");
            setStatus("");
            setPages([""]);
            patch({ ticket: t.id });
            void refresh();
          }}
        />
      )}
      {dialog === "settings" && admin && (
        <RewardSettings csrf={csrf} close={() => setDialog(undefined)} />
      )}
    </div>
  );
}

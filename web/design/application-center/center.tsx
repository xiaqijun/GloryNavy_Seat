import { useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronRight, CircleAlert, Plus } from "lucide-react";
import { useToast } from "@/components/ui/toast-context";
import {
  Button,
  Modal,
  SearchBox,
  Segments,
  Select,
  Status,
} from "@/member-next/ui";
import { DataTable, type Column, type SortOrder } from "@/member-next/table";
import { Mark } from "@/member-next/preview/workbench";
import { usePhoneControls } from "@/member-next/use-phone-controls";
import { t } from "./copy";
import {
  action,
  allKinds,
  caption,
  available,
  loanKinds,
  pilots,
  kinds,
  mine,
  money,
  newTicket,
  phase,
  stamp,
  tasks,
  type Draft,
  type Kind,
  type Ticket,
  type Entry,
} from "./model";
import { Compose, type FormDraft } from "./compose";
import { conflict, quote, rewards } from "./rules";
import { Detail } from "./detail";

const freebies: Kind[] = ["exchange", "contribution"];
const startLabel = t("发起申请", "New request");
const noService = t("贷款服务暂不可用", "Loan service is unavailable");
type Props = {
  rows: Ticket[];
  setRows: (rows: Ticket[]) => void;
  retryDrafts: Draft[];
  saveFailed: (drafts: Draft[]) => void;
  partial: boolean;
  busy: boolean;
  retry: () => void;
  canFund: boolean;
};
type Line = { r: Ticket; event: Entry; at: number; key: string };
function Actions({
  choose,
  close,
  partial,
}: {
  choose: (k: Kind) => void;
  close: () => void;
  partial: boolean;
}) {
  return (
    <Modal title={startLabel} close={close} className="ac-picker">
      {[
        [t("补损与福利", "Benefits & reimbursement"), allKinds.slice(0, 6)],
        [t("借贷与兑换", "Loans & rewards"), allKinds.slice(6)],
      ].map(([title, ids]) => (
        <section key={String(title)}>
          <h3>{title}</h3>
          <div className="ac-choices">
            {(ids as Kind[]).map((k) => {
              const item = kinds[k];
              const off = partial && loanKinds.includes(k);
              return (
                <button
                  type="button"
                  key={k}
                  disabled={off}
                  onClick={() => choose(k)}
                >
                  <Mark icon={item.icon} tone={item.tone} />
                  <span>
                    {item.label}
                    {off ? (
                      <small>{t("暂不可用", "Offline")}</small>
                    ) : (
                      freebies.includes(k) && (
                        <small>{t("免审批", "No review")}</small>
                      )
                    )}
                  </span>
                  <ChevronRight size={16} />
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </Modal>
  );
}
export function Tag({ r }: { r: Ticket }) {
  const [txt, tone] = phase[r.state];
  return <Status tone={tone}>{txt}</Status>;
}
export function Center({
  rows,
  setRows,
  retryDrafts,
  saveFailed,
  partial,
  busy,
  retry,
  canFund,
}: Props) {
  const toast = useToast();
  const [params, patch] = useSearchParams();
  const folder = params.get("view") || "mine";
  const log = folder === "log";
  const todo = folder === "todo";
  const phone = usePhoneControls();
  const pane = useRef<HTMLDivElement>(null);
  const [size, resize] = useState(10);
  const [width, measure] = useState(1200);
  const [sort, order] = useState<SortOrder>({
    column: "time",
    descending: true,
  });
  const [page, go] = useState(1);
  const [filter, select] = useState("");
  const [query, search] = useState("");
  const [saved, save] = useState<Partial<Record<Kind, FormDraft>>>({});
  const accessible = available(rows, partial);
  const data = accessible.filter(mine);
  const pending = tasks(accessible);
  const current = accessible.find((r) => r.key === params.get("detail"));
  const creating = current ? null : params.get("new");
  const form = allKinds.find((k) => k === creating);
  const queryText = query.trim().toLowerCase();
  const shown = log || todo ? accessible : data;
  const matches: Line[] = shown
    .filter((r) => !filter || r.kind === filter)
    .flatMap((r) => {
      const entries = log ? r.logs : [todo ? r.logs[0] : r.logs.at(-1)!];
      return entries.map((event, i) => ({
        key: r.key + "-" + i,
        at: event.at,
        event,
        r,
      }));
    })
    .filter(({ r, event }) =>
      [
        r.id,
        "#" + r.id,
        caption(r).label,
        r.author,
        r.pilot,
        r.batch && pilots[0],
        r.item,
        r.batch,
        r.reference,
        phase[r.state][0],
        r.amount || "",
        log ? event.title : "",
        log ? event.by : "",
        ...(r.facts ?? []).map((i) => i[1]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(queryText),
    )
    .sort((a, b) => (sort.descending ? -1 : 1) * (a.at - b.at));
  // Match either source before collapsing cross-character delivery tasks.
  const picked = new Set(tasks(matches.map((line) => line.r)));
  const list = todo ? matches.filter((line) => picked.has(line.r)) : matches;
  const summary = (r: Ticket) => {
    if (todo && r.batch) {
      const count = accessible.filter((row) => row.batch === r.batch).length;
      return t("合并合同 · " + count + " 项", "Batch · " + count + " items");
    }
    return r.amount ? money(r.amount) : r.item;
  };
  useLayoutEffect(() => {
    const panel = pane.current;
    if (!panel) return;
    const obs = new ResizeObserver(() => {
      measure(panel.clientWidth);
      const h = panel.querySelector(".mn-scroll")?.clientHeight ?? 0;
      const row = Math.min(92, Math.max(60, window.innerHeight * 0.05));
      resize(phone ? 10 : Math.max(3, Math.floor((h - 50) / row)));
    });
    obs.observe(panel);
    const scroll = panel.querySelector(".mn-scroll");
    if (scroll) obs.observe(scroll);
    return () => obs.disconnect();
  }, [phone]);
  const actual = Math.min(page, Math.max(1, Math.ceil(list.length / size)));
  const clear = () => {
    search("");
    select("");
    go(1);
  };
  const open = (r: Ticket) => {
    const next = new URLSearchParams(params);
    next.delete("new");
    next.set("detail", r.key);
    patch(next);
  };
  const close = () => {
    const next = new URLSearchParams(params);
    next.delete("new");
    next.delete("detail");
    save({});
    patch(next, { replace: true });
  };
  const compose = (id: string) => {
    const next = new URLSearchParams(params);
    next.delete("detail");
    next.set("new", id);
    patch(next, { replace: !!creating });
  };
  const compact = width < 1020;
  const columns: Column<Line>[] = [
    {
      id: "subject",
      label: t("申请内容", "Request"),
      width: compact ? "32%" : "26%",
      cell: ({ r }) => {
        const item = caption(r);
        return (
          <button
            type="button"
            className="ac-subject"
            data-grid-action="open"
            onClick={() => open(r)}
          >
            <Mark icon={item.icon} tone={item.tone} />
            <strong>{item.label}</strong>
            <small>#{r.id}</small>
            {width >= 1230 &&
              ["srp", "solo", "supercarrier", "titan"].includes(r.kind) && (
                <small className="ac-hull">{r.item}</small>
              )}
          </button>
        );
      },
    },
    ...(!compact
      ? [
          {
            id: "pilot",
            label: log ? t("操作人", "By") : t("相关角色", "Character"),
            width: "14%",
            cell: ({ r, event }: Line) =>
              log
                ? event.by
                : todo && r.batch
                  ? pilots[0]
                  : r.author || r.pilot,
          },
        ]
      : []),
    {
      id: "item",
      label: log ? t("办理事项", "Event") : t("金额 / 物品", "Amount / item"),
      width: compact ? "28%" : "22%",
      cell: ({ r, event }) => (
        <span className="ac-summary">{log ? event.title : summary(r)}</span>
      ),
    },
    ...(!compact
      ? [
          {
            id: "time",
            label:
              log || todo
                ? t("更新时间", "Updated")
                : t("提交时间", "Submitted"),
            width: "16%",
            sortable: true,
            cell: ({ at }: Line) => <time>{stamp(at)}</time>,
          },
        ]
      : []),
    {
      id: "state",
      label: log ? t("当前状态", "Current state") : t("状态", "Status"),
      cell: ({ r }) => <Tag r={r} />,
    },
    {
      id: "action",
      label: t("操作", "Action"),
      align: "right",
      width: compact ? "80px" : "120px",
      cell: ({ r }) => (
        <Button
          variant="link"
          className="ac-action"
          data-grid-action="open"
          onClick={() => open(r)}
        >
          {log ? t("查看", "View") : action(r)}
        </Button>
      ),
    },
  ];
  function submit(drafts: Draft[], retryFailed = false) {
    const created: Ticket[] = [];
    const rest: Draft[] = [];
    const next = Math.max(...rows.map((r) => r.id), 152) + 1;
    for (const d of drafts) {
      const duplicate = conflict([...rows, ...created], d);
      if (duplicate && retryFailed) continue;
      if (d.redemption) {
        const order = d.redemption;
        const reward = rewards.find((v) => v.id === order.id);
        if (
          !reward ||
          !Number.isInteger(order.count) ||
          order.count <= 0 ||
          order.count > quote(rows, reward).limit ||
          order.charge !== reward.cost * order.count
        ) {
          toast.error(
            t("请重新核对库存和余额", "Check stock and balance again"),
          );
          return;
        }
      }
      if (duplicate) {
        toast.error(
          t(
            "该凭证或项目已有申请，请查看原单。",
            "An existing request uses this evidence or project.",
          ),
        );
        return;
      }
      // This single fixture simulates a lost response after two character submissions.
      if (
        !retryFailed &&
        drafts.length === 3 &&
        d.kind === "activity" &&
        created.length === 2
      ) {
        rest.push(d);
        continue;
      }
      created.push(
        newTicket(
          d,
          next + created.length,
          Math.max(Date.now(), rows[0]?.logs[0].at + 60000 || 0) +
            created.length,
        ),
      );
    }
    const latest = [...created, ...rows];
    setRows(latest);
    save({});
    const unresolved = retryDrafts.filter((d) => !conflict(latest, d));
    saveFailed([
      ...unresolved,
      ...rest.filter(
        (d) =>
          !unresolved.some((v) => v.event === d.event && v.pilot === d.pilot),
      ),
    ]);
    clear();
    order({ column: "time", descending: true });
    patch({}, { replace: true });
    if (created.length && !rest.length)
      toast.success(
        created.length > 1
          ? t(
              "已提交 " + created.length + " 份申请",
              created.length + " requests sent",
            )
          : caption(created[0]).label + " · " + phase[created[0].state][0],
      );
  }
  const empty = !!query || !!filter;
  return (
    <div className="ac-app" ref={pane}>
      <header className="ac-toolbar">
        <Segments
          label={labelForTabs}
          items={[
            { id: "mine", label: t("我的申请", "My requests") },
            {
              id: "todo",
              label: t("待我处理", "To do"),
              count: pending.length,
            },
            { id: "log", label: t("办理记录", "History") },
          ]}
          value={folder}
          onChange={(v) => {
            patch(v === "mine" ? {} : { view: v });
            clear();
            order({ column: "time", descending: true });
          }}
        />
        <div className="ac-filters">
          <SearchBox
            label={
              phone
                ? t("搜索申请", "Search")
                : t("搜索编号、角色或物品", "Search ID, character or item")
            }
            value={query}
            onChange={(q) => {
              search(q);
              go(1);
            }}
          />
          <Select
            label={t("申请类型", "Type")}
            value={filter}
            options={[
              {
                value: "",
                label: phone ? t("全部", "All") : t("全部类型", "All types"),
              },
              ...allKinds.map((k) => ({
                label:
                  k === "loan"
                    ? t("借款与担保", "Loans & guarantees")
                    : kinds[k].label,
                value: k,
              })),
            ]}
            onValueChange={(v) => {
              select(v);
              go(1);
            }}
          />
          <Button
            className="ac-primary"
            aria-label={startLabel}
            onClick={() => compose("all")}
          >
            <Plus size={17} />
            <span>{startLabel}</span>
          </Button>
        </div>
      </header>
      {partial && (
        <div role="alert" className="ac-alert">
          <CircleAlert size={17} />
          <span>
            {noService}
            {t("，借贷记录未计入。", ". Loan records excluded.")}
          </span>
          <Button variant="link" onClick={retry}>
            {t("重试", "Retry")}
          </Button>
        </div>
      )}
      {retryDrafts.length > 0 && (
        <div role="alert" className="ac-alert">
          <CircleAlert size={17} />
          <span>
            {retryDrafts.length === 1
              ? retryDrafts[0].item +
                " · " +
                retryDrafts[0].pilot +
                t(" 提交失败", " failed")
              : retryDrafts.length +
                t(" 份活动福利提交失败", " event requests failed")}
          </span>
          <Button variant="link" onClick={() => submit(retryDrafts, true)}>
            {t("仅重试失败角色", "Retry failed only")}
          </Button>
        </div>
      )}
      <DataTable
        label={t("申请记录", "Requests")}
        columns={columns}
        rowKey={(i) => i.key}
        rows={list.slice((actual - 1) * size, actual * size)}
        page={actual}
        size={size}
        total={list.length}
        onPage={go}
        sort={sort}
        onSort={(v) => {
          order(v);
          go(1);
        }}
        minWidth={0}
        status={
          busy
            ? { state: "loading", title: t("加载中", "Loading") }
            : list.length
              ? undefined
              : {
                  state: "empty",
                  title: empty
                    ? t("没有匹配的记录", "No matches")
                    : partial
                      ? t("其他来源暂无待办", "No other tasks")
                      : t("暂无待处理事项", "All caught up"),
                  action: empty
                    ? t("重置筛选", "Reset filters")
                    : t("查看我的申请", "My requests"),
                  onAction: empty ? clear : () => patch({}),
                }
        }
        mobileRow={({ r, event, at }) => {
          const item = caption(r);
          return (
            <button
              className="ac-mobile-row"
              onClick={() => open(r)}
              type="button"
            >
              <Mark tone={item.tone} icon={item.icon} />
              <strong>
                {item.label} <small>#{r.id}</small>
              </strong>
              <Tag r={r} />
              <span>{log ? event.title : summary(r)}</span>
              <small>
                {log
                  ? event.by
                  : todo && r.batch
                    ? pilots[0]
                    : r.author || r.pilot}{" "}
                · {stamp(at)}
              </small>
              <ChevronRight size={17} />
            </button>
          );
        }}
      />
      {creating === "all" && (
        <Actions choose={compose} close={close} partial={partial} />
      )}
      {form && (!partial || !loanKinds.includes(form)) && (
        <Compose
          key={form}
          canFund={canFund}
          kind={form}
          rows={rows}
          original={saved[form]}
          showExisting={open}
          onBack={(draft) => {
            save({ ...saved, [form]: draft });
            compose("all");
          }}
          onClose={close}
          onSubmit={submit}
        />
      )}
      {current && (
        <Detail
          key={current.key + ":" + current.state + ":" + current.logs.length}
          row={current}
          rows={rows}
          history={log}
          close={close}
          update={(changed) => {
            if (
              changed.key !== current.key ||
              current !== rows.find((v) => v.key === changed.key) ||
              changed.logs.length !== current.logs.length + 1
            )
              return;
            setRows(rows.map((r) => (r.key === changed.key ? changed : r)));
            close();
            toast.success(changed.logs[0].title);
          }}
        />
      )}
    </div>
  );
}
const labelForTabs = t("申请视图", "Request views");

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
import type { LucideIcon } from "lucide-react";
import type { Tone } from "../../ui";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { msg } from "@/lib/i18n";
import { getModuleCatalog } from "@/app/catalog";
import { refreshApprovalQueue } from "@/modules/approval/cache";
import { frontendModules } from "@/app/modules";
import { selectPages } from "@/app/module-registry";
import { memberNavigation, type MemberNavigation } from "../../navigation";
import type { Session } from "@/modules/identity/api";
import { useSession } from "@/modules/identity";
import { useManagementAccess } from "@/modules/access";
import type { AccountAccess } from "@/modules/access/api";
import "./center.css";
import "./compose.css";
import { useRequestData, pathFor } from "./data";
import { WelfareCompose } from "./welfare-compose";
import { usePendingActivityCount } from "./welfare-data";
import { LoanCompose } from "./loan-compose";
import { ExchangeCompose } from "./exchange-compose";
import { usePhoneControls } from "@/member-next/use-phone-controls";
import {
  action,
  allKinds,
  caption,
  loanKinds,
  kinds,
  mine,
  money,
  phase,
  ticketPhase,
  stamp,
  tasks,
  type Kind,
  type Ticket,
  type Entry,
} from "./model";
import { Detail } from "./detail";

const freebies: Kind[] = ["exchange", "contribution"];
const startLabel = msg("发起申请");

type Member = {
  session: Session;
  nav: MemberNavigation;
  access?: AccountAccess;
};
function Mark({ icon: Icon, tone }: { icon: LucideIcon; tone: Tone }) {
  return (
    <span className="mn-mark" data-tone={tone}>
      <Icon size={19} />
    </span>
  );
}
export default function Requests({ member }: { member?: Member } = {}) {
  return member ? (
    <Center key={member.session.user_id} {...member} />
  ) : (
    <RegisteredPage />
  );
}
function RegisteredPage() {
  const auth = useSession();
  const catalog = useQuery({
    queryKey: ["host", "modules"],
    queryFn: ({ signal }) => getModuleCatalog(signal),
    select: (active) => selectPages(frontendModules, active),
  });
  const { access } = useManagementAccess(
    !!catalog.data?.some((p) => p.id === "access.management"),
  );
  if (!auth.data?.session || !catalog.isSuccess)
    return (
      <p>
        {auth.isError || catalog.isError
          ? msg("申请服务暂不可用")
          : msg("加载中")}
      </p>
    );
  return (
    <Center
      key={auth.data.session.user_id}
      session={auth.data.session}
      nav={memberNavigation(catalog.data)}
      access={access.isSuccess ? access.data : undefined}
    />
  );
}
type Line = { r: Ticket; event: Entry; at: number; key: string };
function Actions({
  choose,
  close,
  partial,
  allowed,
}: {
  choose: (k: Kind) => void;
  close: () => void;
  partial: boolean;
  allowed: Kind[];
}) {
  return (
    <Modal title={startLabel} close={close} className="ac-picker">
      {[
        [msg("补损与福利"), allKinds.slice(0, 6)],
        [msg("借贷与兑换"), allKinds.slice(6)],
      ]
        .filter(([, ids]) => (ids as Kind[]).some((k) => allowed.includes(k)))
        .map(([title, ids]) => (
          <section key={String(title)}>
            <h3>{title}</h3>
            <div className="ac-choices">
              {(ids as Kind[])
                .filter((k) => allowed.includes(k))
                .map((k) => {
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
                          <small>{msg("暂不可用")}</small>
                        ) : (
                          freebies.includes(k) && <small>{msg("免审批")}</small>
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
function Tag({ r }: { r: Ticket }) {
  const [txt, tone] = ticketPhase(r);
  return <Status tone={tone}>{txt}</Status>;
}
function Center({ session, nav, access }: Member) {
  const user = session.user_id;
  const client = useQueryClient();
  const {
    rows: accessible,
    actionsReady,
    lockedRecipient,
    busy,
    refreshing,
    failures,
    credit,
    lenderCorporations,
    loanReady,
  } = useRequestData(user, nav, access);
  const recipient = (r: Ticket) =>
    r.state === "payout" && r.batchStatus === "waiting_contract" && !r.contractRecipientId
      ? session.main_character?.name
      : lockedRecipient(r);
  const character = (r: Ticket) =>
    r.batch && r.state === "claim" ? recipient(r) || "—" : r.author || r.pilot;
  const allowed = allKinds.filter((k) => nav.byPath.has(pathFor(k)));
  const partial = failures.length > 0;
  const retryCount = usePendingActivityCount(user);
  const toast = useToast();
  const [params, patch] = useSearchParams();
  const view = params.get("view");
  const folder = view === "todo" || view === "log" ? view : "mine";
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
  const [saved, save] = useState<Partial<Record<Kind, unknown>>>({});

  const data = accessible.filter(mine);
  const pending = tasks(accessible);
  const current = accessible.find((r) => r.key === params.get("detail"));
  const creating = params.has("detail") ? null : params.get("new");
  const form = allKinds.find((k) => k === creating);
  const queryText = query.trim().toLowerCase();
  const shown = log || todo ? accessible : data;
  const matches: Line[] = shown
    .filter((r) => !filter || r.kind === filter)
    .flatMap((r) => {
      const entries = log ? r.logs : [todo ? r.logs[0] : r.logs.at(-1)!];
      return entries.map((event, i) => ({
        key: r.key + "-" + i,
        at: log ? event.at : todo ? r.updated : r.created,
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
        recipient(r),
        r.item,
        r.batch,
        r.reference,
        phase[r.state][0],
        ticketPhase(r)[0],
        r.amount || "",
        log ? event.title : "",
        log ? event.by : "",
        r.source === "welfare"
          ? [
              r.data.detail.contract_id,
              r.data.detail.killmail_id,
              r.data.detail.description,
              r.data.detail.rule?.project_name,
            ].join(" ")
          : "",
        log ? event.note : "",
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
    if (todo && r.batch && r.state === "claim") {
      const count = accessible.filter((row) => row.batch === r.batch).length;
      return msg("合并合同 · {0} 项", count);
    }
    if (r.hint) return r.hint;
    if (r.amount) return money(r.amount);
    if (r.source === "welfare" && r.item === caption(r).label) return "—";
    return r.item;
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
    save({});
    clearRoute();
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
      label: msg("申请内容"),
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
              r.source === "welfare" &&
              (r.amount > 0 || log) &&
              r.data.detail.loss_evidence?.ship_name && (
                <small className="ac-hull">
                  {r.data.detail.loss_evidence.ship_name}
                </small>
              )}
          </button>
        );
      },
    },
    ...(!compact
      ? [
          {
            id: "pilot",
            label: log ? msg("操作人") : msg("相关角色"),
            width: "14%",
            cell: ({ r, event }: Line) =>
              log ? event.by : character(r),
          },
        ]
      : []),
    {
      id: "item",
      label: log ? msg("办理事项") : msg("金额 / 物品"),
      width: compact ? "28%" : "22%",
      cell: ({ r, event }) => (
        <span className="ac-summary">{log ? event.title : summary(r)}</span>
      ),
    },
    ...(!compact
      ? [
          {
            id: "time",
            label: log || todo ? msg("更新时间") : msg("提交时间"),
            width: "16%",
            sortable: true,
            cell: ({ at }: Line) => <time>{stamp(at)}</time>,
          },
        ]
      : []),
    {
      id: "state",
      label: log ? msg("当前状态") : msg("状态"),
      cell: ({ r }) => <Tag r={r} />,
    },
    {
      id: "action",
      label: msg("操作"),
      align: "right",
      width: compact ? "80px" : "120px",
      cell: ({ r }) => (
        <Button
          variant="link"
          className="ac-action"
          data-grid-action="open"
          onClick={() => open(r)}
        >
          {log ? msg("查看") : action(r)}
        </Button>
      ),
    },
  ];

  const clearRoute = () => {
    const next = new URLSearchParams();
    if (folder !== "mine") next.set("view", folder);
    patch(next, { replace: true });
  };
  function done(id?: string) {
    void client.invalidateQueries({ queryKey: ["requests", user] });
    refreshApprovalQueue(client, user);
    for (const key of ["welfare", "loan", "exchange", "approval", "workbench"])
      void client.invalidateQueries({ queryKey: [key], refetchType: "none" });
    save({});
    if (form) {
      clear();
      order({ column: "time", descending: true });
      const detail = id && loanKinds.includes(form) ? form + "-" + id : "";
      patch(detail ? { detail } : {}, { replace: true });
    } else clearRoute();
    toast.success(
      (form ? msg("申请已提交") : msg("办理成功")) + (id ? " #" + id : ""),
    );
  }
  const props = {
    user,
    csrf: session.csrf_token,
    initial: params,
    onClose: close,
    onBack: () => compose("all"),
    onSuccess: done,
    draft: form ? saved[form] : undefined,
    onDraft: (v: unknown) => {
      if (form) save((prev) => ({ ...prev, [form]: v }));
    },
  };
  const supported = form && allowed.includes(form);
  const missing =
    !busy &&
    ((!!params.get("detail") && !current && !partial && !refreshing) ||
      (creating && (creating === "all" ? !allowed.length : !supported)));
  const empty = !!query || !!filter;
  return (
    <div className="ac-app" ref={pane}>
      <header className="ac-toolbar">
        <Segments
          label={labelForTabs}
          items={[
            { id: "mine", label: msg("我的申请") },
            {
              id: "todo",
              label: msg("待我处理"),
              count: busy || partial ? undefined : pending.length,
            },
            { id: "log", label: msg("办理记录") },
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
            label={phone ? msg("搜索申请") : msg("搜索编号、角色或物品")}
            value={query}
            onChange={(q) => {
              search(q);
              go(1);
            }}
          />
          <Select
            label={msg("申请类型")}
            value={filter}
            options={[
              {
                value: "",
                label: phone ? msg("全部") : msg("全部类型"),
              },
              ...allowed.map((k) => ({
                label: k === "loan" ? msg("借款与担保") : kinds[k].label,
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
            disabled={!allowed.length}
            aria-label={startLabel}
            onClick={() => compose("all")}
          >
            <Plus size={17} />
            <span>{startLabel}</span>
          </Button>
        </div>
      </header>

      {failures.map(({ path, label, q }) => (
        <div role="alert" className="ac-alert" key={path}>
          <CircleAlert size={17} />
          <span>{msg("{0}记录暂不可用，未计入列表", label)}</span>
          <Button
            variant="link"
            disabled={q.isFetching}
            onClick={() => void q.refetch()}
          >
            {msg("重试")}
          </Button>
        </div>
      ))}
      {missing && (
        <div role="alert" className="ac-alert">
          <span>{msg("该申请不存在或无权查看")}</span>
          <Button variant="link" onClick={close}>
            {msg("关闭")}
          </Button>
        </div>
      )}
      {retryCount > 0 && allowed.includes("activity") && (
        <div role="alert" className="ac-alert">
          <CircleAlert size={17} />
          <span>{msg("{0} 份活动福利提交失败", retryCount)}</span>
          <Button variant="link" onClick={() => compose("activity")}>
            {msg("仅重试失败角色")}
          </Button>
        </div>
      )}
      <DataTable
        label={msg("申请记录")}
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
            ? { state: "loading", title: msg("加载中") }
            : list.length
              ? undefined
              : {
                  state: "empty",
                  title: empty
                    ? msg("没有匹配的记录")
                    : partial
                      ? msg("可用来源暂无记录")
                      : todo
                        ? msg("暂无待处理事项")
                        : log
                          ? msg("暂无办理记录")
                          : msg("暂无申请"),
                  action: empty
                    ? msg("重置筛选")
                    : todo || log
                      ? msg("查看我的申请")
                      : allowed.length
                        ? startLabel
                        : undefined,
                  onAction: empty
                    ? clear
                    : todo || log
                      ? () => patch({})
                      : () => compose("all"),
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
                {log ? event.by : character(r)}{" "}
                · {stamp(at)}
              </small>
              <ChevronRight size={17} />
            </button>
          );
        }}
      />

      {creating === "all" && allowed.length > 0 && (
        <Actions
          choose={compose}
          close={close}
          partial={!loanReady}
          allowed={allowed}
        />
      )}
      {supported &&
        form &&
        (form === "loan" || form === "contribution" ? (
          loanReady ? (
            <LoanCompose
              key={form}
              kind={form}
              {...props}
              availableCredit={credit}
              lenderCorporations={lenderCorporations}
            />
          ) : (
            !busy && <Button onClick={close}>{msg("返回列表")}</Button>
          )
        ) : form === "exchange" ? (
          <ExchangeCompose kind={form} {...props} />
        ) : (
          <WelfareCompose
            key={form}
            kind={form}
            {...props}
            showExisting={(id) => {
              const next = new URLSearchParams();
              next.set("detail", "welfare-" + id);
              patch(next, { replace: true });
              void client.invalidateQueries({
                queryKey: ["requests", user, "all", "welfare"],
              });
            }}
          />
        ))}
      {current && (
        <Detail
          key={current.key + ":" + current.data.version + ":" + current.state}
          row={current}
          actionsReady={actionsReady(current)}
          rows={accessible}
          history={log}
          close={close}
          user={user}
          csrf={session.csrf_token}
          onSuccess={done}
          lenderCorporations={lenderCorporations}
          recipient={recipient(current)}
        />
      )}
    </div>
  );
}
const labelForTabs = msg("申请视图");

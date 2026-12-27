import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  ChevronRight,
  ClipboardCheck,
  FileText,
  ShieldPlus,
} from "lucide-react";
import { msg } from "@/lib/i18n";
import { EveImage } from "@/components/eve-image";
import * as api from "@/modules/welfare/api";
import { Board, CaseView } from "@/modules/welfare/page";
import { capitalAmount, capitalMoney } from "@/modules/welfare/capital-api";
import { Select, Status, StateBlock, SearchBox, DetailDrawer } from "../../ui";
import { DataTable, type Column } from "../../table";
import { Failure, Loading, Refresh } from "../shared";
import { stamp } from "../ledger";
import { Inspect, Paging, type BusinessProps } from "./common";
import { useBusinessParams } from "./params";
import { visibleCases, contains } from "./records";
import { Losses } from "./losses";
import "@/modules/welfare/welfare.css";

type Options = BusinessProps & { losses: boolean };
export default function Support(props: Options) {
  const { user_id: user } = props.session;
  const { params, patch } = useBusinessParams();
  const root = useQuery({
    queryKey: ["welfare", "context", user],
    queryFn: ({ signal }) => api.context("", signal),
    refetchInterval: 60000,
  });
  if (root.isError) return <Failure error={root.error} retry={root.refetch} />;
  if (root.isPending) return <Loading />;
  const corps = root.data.corporations;
  const requested = params.get("corp");
  const corp = requested ? corps.find((c) => c.id === requested) : corps[0];
  if (!corps.length)
    return <StateBlock state="empty" title={msg("暂无可用军团")} />;
  if (!corp)
    return (
      <StateBlock
        state="denied"
        title={msg("当前身份无权查看该页面")}
        action={msg("重置筛选")}
        onAction={() => patch({ corp: "", case: "", pilot: "", km: "" }, true)}
      />
    );
  return (
    <SupportBoard {...props} key={corp.id} corp={corp.id} root={root.data} />
  );
}
function SupportBoard({
  session,
  canReview,
  losses,
  corp,
  root,
}: Options & { corp: string; root: api.Context }) {
  const { user_id: user, csrf_token: csrf } = session;
  const { params, patch } = useBusinessParams();
  const navigate = useNavigate();
  const records = params.get("view") === "mine";
  const context = useQuery({
    queryKey: ["welfare", "context", user, corp],
    queryFn: ({ signal }) => api.context(corp, signal),
    refetchInterval: 60000,
  });
  const change = (v: string) => patch({ view: v, case: "", km: "" });
  const corporation = context.data?.corporations.find((c) => c.id === corp);
  return (
    <div className="op-support">
      <div className="op-line">
        <nav
          aria-label={losses ? msg("舰船损失") : msg("军团福利")}
          className="op-tabs"
        >
          <button
            aria-current={!records ? "page" : undefined}
            onClick={() => change("")}
          >
            <ShieldPlus />
            {losses ? msg("损失记录") : msg("福利项目")}
          </button>
          <button
            aria-current={records ? "page" : undefined}
            onClick={() => change("mine")}
          >
            <FileText />
            {msg("我的申请")}
          </button>
        </nav>
        <div className="op-tools">
          {canReview && (
            <Link
              className="mn-link"
              to={
                "/approvals?view=pending&corporation=" +
                encodeURIComponent(corp)
              }
            >
              <ClipboardCheck size={16} />
              {msg("审批中心")}
            </Link>
          )}
          <Select
            label={msg("军团")}
            options={root.corporations.map((c) => ({
              value: c.id,
              label: c.name,
            }))}
            value={corp}
            onValueChange={(id) =>
              patch({ corp: id, case: "", pilot: "", km: "" })
            }
          />
        </div>
      </div>
      {context.isError ? (
        <Failure error={context.error} retry={context.refetch} />
      ) : context.isPending ? (
        <Loading />
      ) : !corporation ? (
        <StateBlock state="denied" title={msg("当前身份无权查看该页面")} />
      ) : records ? (
        <MyCases
          corp={corp}
          user={user}
          losses={losses}
          csrf={csrf}
          context={context.data}
        />
      ) : losses ? (
        <Losses user={user} corp={corp} csrf={csrf} context={context.data} />
      ) : (
        <div className="welfare-page op-welfare">
          <Board
            corp={corp}
            user={user}
            csrf={csrf}
            onRequest={(kind, project, character) => {
              const query = new URLSearchParams({ new: kind, corp });
              if (project) query.set("project", project);
              const pilot = character || params.get("pilot");
              if (pilot) query.set("pilot", pilot);
              const contract = params.get("contract");
              if (contract && (kind === "supercarrier" || kind === "titan"))
                query.set("contract", contract);
              navigate("/requests?" + query);
            }}
            memberActions={(group) =>
              group === "loss" ? (
                <Link
                  className="mn-link"
                  to={"/losses?corp=" + encodeURIComponent(corp)}
                >
                  {msg("申请补损")}
                  <ArrowUpRight size={16} />
                </Link>
              ) : null
            }
          />
        </div>
      )}
    </div>
  );
}
function caseMoney(item: api.Case) {
  const capital = ["supercarrier", "titan"].includes(item.kind);
  const value = capital ? capitalAmount(item) : item.award_minor;
  if (!value) return "—";
  if (item.kind === "grant") return msg("{0} 果壳币", api.money(value));
  return (
    (capital && !item.award_minor ? msg("预计 · ISK") + " " : "") +
    capitalMoney(value) +
    (capital && !item.award_minor ? "" : " ISK")
  );
}
function MyCases({
  corp,
  user,
  csrf,
  losses,
  context,
}: {
  corp: string;
  user: string;
  csrf: string;
  losses: boolean;
  context: api.Context;
}) {
  const [search, setSearch] = useState("");
  const [cursors, turn] = useState([""]);
  const [kind, choose] = useState("");
  const [state, chooseState] = useState("");
  const { params, patch } = useBusinessParams();
  const client = useQueryClient();
  const cursor = cursors[cursors.length - 1];
  const q = useQuery({
    queryKey: ["welfare", "cases", user, corp, false, kind, cursor],
    queryFn: ({ signal }) => api.list(corp, false, kind, cursor, signal),
    refetchInterval: 30000,
  });
  const id = params.get("case") || "";
  const detail = useQuery({
    queryKey: ["welfare", "case", user, id],
    queryFn: ({ signal }) => api.detail(id, signal),
    enabled: /^[1-9]\d*$/.test(id),
    retry: false,
    staleTime: 0,
  });
  const cases = visibleCases(
    q.isSuccess ? q.data.items : [],
    user,
    corp,
    losses,
  );
  const rows = cases.filter(
    (v) =>
      (!state || state === v.state) &&
      contains(
        search,
        v.id,
        api.caseLabel(v),
        v.detail.character_name,
        v.detail.loss_evidence?.solar_system_name,
        v.detail.killmail_id,
        v.reference,
        api.states[v.state],
      ),
  );
  const open = (v: api.Case) => patch({ case: v.id });
  const close = () => patch({ case: "" }, true);
  const project = (v: api.Case) => (
    <span className="op-item">
      {v.detail.ship_type_id && v.detail.ship_type_id !== "0" ? (
        <EveImage kind="type" id={v.detail.ship_type_id} />
      ) : (
        <FileText />
      )}
      <span>
        <b>{v.detail.loss_evidence?.ship_name || api.caseLabel(v)}</b>
        <small>
          #{v.id}
          {v.detail.loss_evidence?.ship_name ? " · " + api.caseLabel(v) : ""}
        </small>
      </span>
    </span>
  );
  const status = (v: api.Case) => (
    <Status
      tone={
        v.state === "completed"
          ? "mint"
          : v.state === "rejected"
            ? "rose"
            : "gold"
      }
    >
      {api.states[v.state] || v.state}
    </Status>
  );
  const columns: Column<api.Case>[] = [
    {
      id: "ship",
      label: msg("项目"),
      width: "23%",
      cell: (v) => (
        <button
          className="op-name"
          data-grid-action="open"
          onClick={() => open(v)}
        >
          {project(v)}
        </button>
      ),
    },
    {
      id: "character",
      label: msg("接收角色"),
      width: "14%",
      cell: (v) => v.detail.character_name || "—",
    },
    {
      id: "context",
      label: losses ? msg("星系") : msg("结算编号"),
      cell: (v) =>
        losses
          ? v.detail.loss_evidence?.solar_system_name || "—"
          : v.reference || "—",
    },
    {
      id: "amount",
      label: msg("核准金额"),
      width: "16%",
      align: "right",
      cell: caseMoney,
    },
    { id: "state", label: msg("状态"), width: "12%", cell: status },
    {
      id: "date",
      label: msg("提交时间"),
      width: "16%",
      cell: (v) => stamp(v.created_at),
    },
    {
      id: "inspect",
      label: msg("查看"),
      width: "68px",
      cell: (v) => (
        <Inspect label={msg("查看记录 {0}", v.id)} open={() => open(v)} />
      ),
    },
  ];
  const next = q.isSuccess ? q.data.next_cursor : "";
  const current =
    detail.isSuccess && detail.data.item.id === id
      ? visibleCases([detail.data.item], user, corp, losses)[0]
      : undefined;
  return (
    <div className="op-list">
      <div className="op-tools">
        <Select
          label={msg("状态")}
          value={state}
          options={[
            { value: "", label: msg("全部状态") },
            ...Array.from(
              new Set([...cases.map((c) => c.state), state].filter(Boolean)),
              (value) => ({
                value,
                label: api.states[value] || value,
              }),
            ),
          ]}
          onValueChange={chooseState}
        />
        <SearchBox
          label={msg("搜索本页记录")}
          value={search}
          onChange={setSearch}
        />
        {losses && (
          <Select
            label={msg("补损类型")}
            value={kind}
            options={[
              { value: "", label: msg("全部类型") },
              ...api.activeLossKinds.map((value) => ({
                value,
                label: api.kinds[value],
              })),
            ]}
            onValueChange={(v) => {
              choose(v);
              turn([""]);
              setSearch("");
            }}
          />
        )}
        <Refresh onClick={() => void q.refetch()} pending={q.isFetching} />
      </div>
      {q.isError ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : q.isPending ? (
        <Loading />
      ) : (
        <DataTable
          label={msg("我的申请")}
          columns={columns}
          rows={rows}
          rowKey={(v) => v.id}
          minWidth={720}
          status={
            rows.length
              ? undefined
              : search || kind || state
                ? {
                    state: "empty",
                    title: msg("暂无符合条件的记录"),
                    action: msg("重置筛选"),
                    onAction: () => {
                      turn([""]);
                      choose("");
                      chooseState("");
                      setSearch("");
                    },
                  }
                : {
                    state: "empty",
                    title: next ? msg("本页暂无匹配记录") : msg("暂无记录"),
                  }
          }
          mobileRow={(v) => (
            <button
              className="op-mobile"
              data-grid-action="open"
              onClick={() => open(v)}
            >
              {project(v)}
              {status(v)}
              <ChevronRight />
              <small>
                {v.detail.character_name || "—"} ·{" "}
                {v.detail.loss_evidence?.solar_system_name}{" "}
                {stamp(v.created_at)}
              </small>
              <b>{caseMoney(v)}</b>
            </button>
          )}
        />
      )}
      <Paging
        newer={
          cursors.length > 1 ? () => turn(cursors.slice(0, -1)) : undefined
        }
        older={
          next && !cursors.includes(next)
            ? () => turn([...cursors, next])
            : undefined
        }
      />
      {id &&
        (current ? (
          <CaseView
            key={id}
            user={user}
            csrf={csrf}
            item={current}
            policy={context.policies.find((p) => p.kind === current.kind)}
            manage={false}
            admin={false}
            close={close}
            done={() => {
              close();
              for (const key of ["welfare", "approval", "exchange"])
                void client.invalidateQueries({ queryKey: [key] });
            }}
          />
        ) : (
          <DetailDrawer title={msg("我的申请")} close={close}>
            {detail.isError ? (
              <Failure error={detail.error} retry={detail.refetch} />
            ) : detail.isFetching ? (
              <Loading />
            ) : (
              <StateBlock
                state="denied"
                title={msg("当前身份无权查看该页面")}
              />
            )}
          </DetailDrawer>
        ))}
    </div>
  );
}

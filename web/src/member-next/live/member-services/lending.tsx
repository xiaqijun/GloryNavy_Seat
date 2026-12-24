import { Distribution } from "../distribution";
import { useEffect, useState } from "react";
import { usePhoneControls } from "../../use-phone-controls";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BadgeCheck,
  ClipboardCheck,
  ChevronRight,
  Ellipsis,
  Landmark,
  Plus,
  Wallet,
} from "lucide-react";
import { Dropdown } from "antd";
import {
  AccountCharacterSelect,
  type AccountCharacterOption,
} from "@/components/account-character-select";
import { FormDialog } from "@/components/ui/form-dialog";
import { useToast } from "@/components/ui/toast-context";
import { msg, getLocale } from "@/lib/i18n";
import { getCharacters } from "@/modules/identity";
import type { Session } from "@/modules/identity/api";
import * as api from "@/modules/loan/api";
import { LoanAmount } from "@/modules/loan/amount";
import { RepaymentFields } from "@/modules/loan/repayment";
import {
  initialRepayment,
  repaymentInput,
} from "@/modules/loan/repayment-model";
import {
  parseSecurityAmount,
  parseWholeISK,
  securityMoney,
} from "@/modules/loan/security-format";
import {
  ContributionRow,
  GuaranteeInvite,
  PolicySettings,
  EvaluationHistory,
} from "@/modules/loan/page";
import {
  Button,
  Panel,
  StateBlock,
  TextField,
  Select,
  Segments,
} from "../../ui";
import { useBusinessParams } from "../operations/params";
import { Refresh, Failure, Loading } from "../shared";
import { loanView, ownLoans } from "./rules";
import { moveFocus } from "../../keyboard";
import { LoanRecord } from "./loan-record";
import "./lending.css";

function loanTerm(item: api.Case) {
  return item.requested_due_at
    ? msg("指定日期")
    : item.installment_count > 1
      ? msg("分期还款")
      : msg("{0} 天", item.interval_days);
}

function dueDate(item: api.Case) {
  const date = item.requested_due_at || item.first_due_at;
  if (!date) return msg("放款核验后 {0} 天首次还款", item.interval_days);
  const day = new Date(date).toLocaleDateString(
    getLocale(),
    item.requested_due_at ? { timeZone: "Asia/Shanghai" } : undefined,
  );
  return item.installment_count > 1 ? msg("首期还款时间") + " · " + day : day;
}
type Request = "borrow" | "lend";
function RequestForm({
  kind,
  csrf,
  characters,
  pool,
  close,
  saved,
}: {
  kind: Request;
  csrf: string;
  characters: AccountCharacterOption[];
  pool: api.Pool;
  close: () => void;
  saved: () => void;
}) {
  const borrowing = kind === "borrow";
  const [amount, setAmount] = useState(""),
    [person, setPerson] = useState(characters[0]?.id ?? ""),
    [source, setSource] = useState("personal"),
    [corp, setCorp] = useState("");
  const [repayment, setRepayment] = useState(initialRepayment);
  const minor = borrowing ? parseSecurityAmount(amount) : parseWholeISK(amount);
  const valid =
    minor !== null &&
    characters.some((c) => c.id === person) &&
    (borrowing ||
      source === "personal" ||
      (/^[1-9]\d*$/.test(corp) && Number.isSafeInteger(Number(corp))));
  const action = useMutation({
    mutationFn: async () => {
      if (!valid) return;
      if (borrowing)
        await api.createApplication(csrf, {
          pool_id: Number(pool.id),
          borrower_character_id: Number(person),
          principal_minor: minor,
          ...repaymentInput(repayment),
        });
      else
        await api.createContribution(csrf, {
          lender_kind: source,
          source_character_id: Number(person),
          corporation_id: source === "corporation" ? Number(corp) : 0,
          amount_minor: minor,
        });
    },
    onSuccess: saved,
    retry: false,
  });
  return (
    <FormDialog
      title={borrowing ? msg("申请借款") : msg("出借资金")}
      size="form"
      className="loan-form ms-request"
      busy={action.isPending}
      close={close}
      submitLabel={borrowing ? msg("提交申请") : msg("提交出借")}
      disabled={!valid || action.isPending}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !action.isPending) action.mutate();
      }}
    >
      <AccountCharacterSelect
        label={borrowing ? msg("收款角色") : msg("出借角色")}
        characters={characters}
        value={person}
        onChange={setPerson}
        autoFocus
      />
      <TextField
        label={borrowing ? msg("本金（ISK）") : msg("出借额度（ISK）")}
        inputMode={borrowing ? "decimal" : "numeric"}
        required
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        error={
          amount && minor === null
            ? borrowing
              ? msg("请输入大于零的金额，最多两位小数")
              : msg("请输入正整数 ISK")
            : undefined
        }
      />
      {borrowing ? (
        <div className="loan-repayment-fields">
          <RepaymentFields value={repayment} onChange={setRepayment} />
        </div>
      ) : (
        <>
          <Select
            label={msg("出借类型")}
            value={source}
            options={[
              { value: "personal", label: msg("个人") },
              { value: "corporation", label: msg("军团") },
            ]}
            onValueChange={setSource}
          />
          {source === "corporation" && (
            <TextField
              label={msg("出借军团 ID")}
              inputMode="numeric"
              required
              value={corp}
              onChange={(e) => setCorp(e.target.value)}
              error={
                corp &&
                (!/^[1-9]\d*$/.test(corp) ||
                  !Number.isSafeInteger(Number(corp)))
                  ? msg("请输入有效的军团 ID")
                  : undefined
              }
            />
          )}
        </>
      )}
      {action.isError && (
        <p role="alert" className="loan-form-message">
          {action.error.message}
        </p>
      )}
    </FormDialog>
  );
}
export default function Lending({
  session,
  path,
}: {
  session: Session;
  path: string;
}) {
  const { user_id: user, csrf_token: csrf } = session;
  const client = useQueryClient(),
    navigate = useNavigate(),
    toast = useToast();
  const { params } = useBusinessParams();
  const view = loanView(path, params.get("view"));
  const business = view === "business",
    summary = view === "dashboard";
  const phone = usePhoneControls();
  const [ledger, selectLedger] = useState("cases");
  const [showChart, setShowChart] = useState(false);
  useEffect(() => {
    const tall = window.matchMedia(
      "(min-width: 1111px) and (min-height: 901px)",
    );
    const update = () => setShowChart(tall.matches);
    update();
    tall.addEventListener("change", update);
    return () => tall.removeEventListener("change", update);
  }, []);
  const [form, setForm] = useState<Request>(),
    [scope, setScope] = useState("mine");
  const history = useQuery({
    queryKey: ["loan", "evaluations", user],
    queryFn: ({ signal }) => api.evaluations(signal),
    enabled: summary,
    staleTime: 30_000,
  });
  const ctx = useQuery({
    queryKey: ["loan", "context", user],
    queryFn: ({ signal }) => api.context(signal),
    staleTime: 30000,
  });
  const context = ctx.isSuccess ? ctx.data : undefined;
  const enabled = !!context && (business || summary);
  const cases = useQuery({
    queryKey: ["loan", "cases", user],
    queryFn: ({ signal }) => api.cases(signal),
    enabled,
    staleTime: 15000,
  });
  const identity = useQuery({
    queryKey: ["identity", "characters", user],
    queryFn: ({ signal }) => getCharacters(signal),
    enabled,
    staleTime: 30000,
  });
  const contributions = useQuery({
    queryKey: ["loan", "contributions", user],
    queryFn: ({ signal }) => api.contributions(signal),
    enabled: enabled && business,
    staleTime: 15000,
  });
  const guarantees = useQuery({
    queryKey: ["loan", "guarantees", user],
    queryFn: ({ signal }) => api.guarantees(signal),
    enabled: enabled && business,
    staleTime: 15000,
  });
  const candidates = useQuery({
    queryKey: ["loan", "guarantee-candidates", user],
    queryFn: ({ signal }) => api.guaranteeCandidates(signal),
    enabled,
    staleTime: 60000,
  });
  const refresh = () => void client.invalidateQueries({ queryKey: ["loan"] });
  if (ctx.isError)
    return <Failure error={ctx.error} retry={() => void ctx.refetch()} />;
  if (!context) return <Loading />;
  const pools = context.pools.filter((p) => p.state === "open");
  const main = session.main_character ?? session.character;
  const chars: AccountCharacterOption[] = (
    identity.isSuccess ? identity.data.characters : []
  )
    .filter((c) => c.status === "active")
    .map((c) => ({ ...c, account_id: user }))
    .sort((a, b) => Number(b.id === main.id) - Number(a.id === main.id));
  const mine = ownLoans(cases.data?.items ?? [], user);
  const others = mine.length !== (cases.data?.items.length ?? 0);
  const rows = business && scope === "all" && others ? cases.data!.items : mine;
  const officers = context.loan_officers ?? [];
  const account = context.credit;
  const pool = context.pool_summary;
  const open = pools.length > 0;
  const choose = (target: string) => {
    const next = new URLSearchParams(params);
    next.delete("view");
    if (target !== "dashboard") next.set("view", target);
    navigate({
      pathname: target === "dashboard" ? "/loans" : "/loans/operations",
      search: next.toString(),
    });
  };
  const tabs = [
    { id: "dashboard", label: msg("贷款看板") },
    { id: "business", label: msg("贷款办理") },
    { id: "evaluations", label: msg("评估记录") },
    ...(context.can_manage_pool
      ? [{ id: "risk", label: msg("风控设置") }]
      : []),
  ];
  const ledgers = [
    { id: "cases", label: msg("我的贷款") },
    { id: "guarantees", label: msg("我的担保邀请") },
    { id: "lending", label: msg("出借记录") },
  ];
  const pending = [
    ctx,
    cases,
    identity,
    contributions,
    guarantees,
    candidates,
  ].some((q) => q.isFetching);
  const failed = [cases, identity].find((q) => q.isError);
  const total = (title: string, minor?: number) => (
    <div key={title}>
      <dt>{title}</dt>
      <dd>{minor == null ? "—" : <LoanAmount minor={minor} />}</dd>
    </div>
  );
  const loanRows = (
    <section className="mn-card ms-records">
      {(summary || others) && (
        <header className="mn-tools">
          {summary && <h2>{msg("我的贷款")}</h2>}
          {summary ? (
            <Button
              variant="link"
              className="mn-link"
              onClick={() => choose("business")}
            >
              {msg("贷款办理")} <ArrowRight size={16} />
            </Button>
          ) : (
            others && (
              <Segments
                label={msg("贷款范围")}
                items={[
                  { id: "mine", label: msg("我的贷款") },
                  { id: "all", label: msg("全部贷款") },
                ]}
                value={scope}
                onChange={setScope}
              />
            )
          )}
        </header>
      )}
      {failed ? (
        <Failure error={failed.error} retry={refresh} />
      ) : cases.isPending || identity.isPending ? (
        <Loading />
      ) : rows.length === 0 ? (
        <StateBlock state="empty" title={msg("暂无贷款记录")} />
      ) : (
        <>
          {candidates.isError && (
            <div role="alert">
              {candidates.error.message}{" "}
              <Button
                variant="link"
                className="mn-link"
                onClick={() => void candidates.refetch()}
              >
                {msg("重试")}
              </Button>
            </div>
          )}
          <div className="loan-table-wrap">
            <table
              className="loan-cases-table"
              aria-label={
                business && scope === "all" && others
                  ? msg("全部贷款")
                  : msg("我的贷款")
              }
            >
              <thead>
                <tr>
                  {[
                    msg("借款记录"),
                    msg("借款本金"),
                    msg("状态"),
                    msg("详情"),
                  ].map((c) => (
                    <th key={c} scope="col">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody
                key={JSON.stringify([user, view, ledger, scope])}
                onKeyDown={(event) => moveFocus(event, ".ms-loan-toggle")}
              >
                {(summary ? rows.slice(0, 6) : rows).map((item) => (
                  <LoanRecord
                    key={item.id}
                    csrf={csrf}
                    userId={user}
                    item={item}
                    administrator={context.administrator}
                    guarantors={
                      candidates.isSuccess ? candidates.data.items : []
                    }
                    pool={context.pools.find((p) => p.id === item.pool_id)}
                    characters={chars}
                    officers={officers}
                    dueDate={dueDate}
                    term={loanTerm(item)}
                    defaultHaircutBPS={
                      Number(pools[0]?.config?.collateral_haircut_bps) || 7000
                    }
                    onDone={refresh}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
  const creditLimit = (
    <div>
      <dt>
        <Wallet aria-hidden size={20} />
        {msg("个人额度")}
      </dt>
      <dd>
        {account.state === "provisional" || account.total_limit_minor == null
          ? "—"
          : securityMoney(account.total_limit_minor)}
      </dd>
    </div>
  );
  const score = (
    <div>
      <dt>
        <BadgeCheck aria-hidden size={20} />
        {msg("信用评分")}
      </dt>
      <dd>
        {account.state === "provisional"
          ? msg("待评估")
          : account.score == null
            ? "—"
            : account.score + " / 100"}
      </dd>
    </div>
  );
  const poolStatus = open ? msg("贷款池开放") : msg("统一贷款池暂不可用");
  return (
    <div
      className="ms-loan"
      data-ledger={business ? ledger : undefined}
      data-view={view}
    >
      {business && (
        <section className="mn-card ms-credit">
          <dl className="ms-metrics">
            {creditLimit}
            {score}
            <div>
              <dt>
                <Landmark aria-hidden size={20} />
                {msg("统一贷款池")}
              </dt>
              <dd>{poolStatus}</dd>
            </div>
          </dl>
        </section>
      )}
      <div className="mn-tools ms-loan-tools">
        {business ? (
          <Button
            variant="link"
            className="ms-dashboard"
            onClick={() => choose("dashboard")}
          >
            <Landmark size={16} aria-hidden />
            {msg("贷款看板")}
            <ChevronRight size={14} aria-hidden />
          </Button>
        ) : (
          <Segments
            label={msg("贷款页面")}
            value={view}
            items={tabs}
            onChange={choose}
          />
        )}
        {business && !phone && (
          <Segments
            label={msg("贷款办理")}
            value={ledger}
            onChange={selectLedger}
            items={ledgers}
          />
        )}
        <div className="mn-options">
          {summary && <span>{poolStatus}</span>}
          {(!phone || !business) && (
            <Refresh pending={pending} onClick={refresh} />
          )}
          {business && (
            <Dropdown
              trigger={["click"]}
              menu={{
                selectedKeys: [ledger],
                items: [
                  ...(phone
                    ? [
                        ...ledgers.map(({ id, label }) => ({
                          key: id,
                          label,
                          onClick: () => selectLedger(id),
                        })),
                        {
                          key: "lend",
                          label: msg("出借资金"),
                          disabled: !open || !chars.length,
                          onClick: () => setForm("lend"),
                        },
                        {
                          key: "refresh",
                          label: msg("刷新"),
                          disabled: pending,
                          onClick: refresh,
                        },
                      ]
                    : []),
                  ...(ledger === "cases" && cases.isSuccess
                    ? [
                        {
                          key: "chart",
                          label: showChart
                            ? msg("收起本金图表")
                            : msg("显示本金图表"),
                          onClick: () => setShowChart(!showChart),
                        },
                      ]
                    : []),
                  ...tabs
                    .filter(
                      (tab) => tab.id === "evaluations" || tab.id === "risk",
                    )
                    .map(({ id, label }) => ({
                      key: id,
                      label,
                      onClick: () => choose(id),
                    })),
                ],
              }}
            >
              <Button
                variant="outline"
                size="icon"
                aria-label={msg("更多贷款操作")}
              >
                <Ellipsis size={18} />
              </Button>
            </Dropdown>
          )}
          {(business || summary) && (
            <>
              {!!identity.isSuccess && !chars.length && (
                <span>{msg("当前账号没有可用的绑定角色")}</span>
              )}
              {(!phone || !business) && (
                <Button
                  variant="outline"
                  disabled={!open || !chars.length}
                  onClick={() => setForm("lend")}
                >
                  {msg("出借资金")}
                </Button>
              )}
              <Button
                disabled={!open || !chars.length}
                onClick={() => setForm("borrow")}
              >
                <Plus size={17} aria-hidden /> {msg("申请借款")}
              </Button>
            </>
          )}
        </div>
      </div>
      {summary && (
        <section className="mn-card ms-credit">
          <dl className="ms-metrics">
            {score}
            {creditLimit}
            <div>
              <dt>
                <ClipboardCheck aria-hidden size={20} />
                {msg("待审批")}
              </dt>
              <dd>
                {cases.isSuccess
                  ? mine.filter((item) => item.state === "submitted").length
                  : "—"}
              </dd>
            </div>
          </dl>
        </section>
      )}
      {view === "risk" ? (
        context.can_manage_pool ? (
          <PolicySettings
            csrf={csrf}
            pools={pools}
            context={context}
            onRefresh={refresh}
          />
        ) : (
          <StateBlock
            state="denied"
            title={msg("当前账号没有贷款风控配置权限")}
            action={msg("贷款看板")}
            onAction={() => choose("dashboard")}
          />
        )
      ) : view === "evaluations" ? (
        <EvaluationHistory />
      ) : (
        <>
          {form && open && (
            <RequestForm
              kind={form}
              csrf={csrf}
              characters={chars}
              pool={pools[0]}
              close={() => setForm(undefined)}
              saved={() => {
                toast.success(
                  form === "borrow"
                    ? msg("贷款申请已提交")
                    : msg("出借额度已提交，请完成入金合同"),
                );
                setForm(undefined);
                setScope("mine");
                selectLedger(form === "borrow" ? "cases" : "lending");
                refresh();
                if (!business) choose("business");
              }}
            />
          )}

          <div className="ms-ledger" data-side={business}>
            {summary &&
              (history.isError ? (
                <Failure
                  error={history.error}
                  retry={() => void history.refetch()}
                />
              ) : history.isPending ? (
                <Loading />
              ) : (
                <Distribution
                  title={msg("信用评估记录") + " · " + msg("评分")}
                  points={history.data.items
                    .filter((x) => x.account_id === user)
                    .sort(
                      (a, b) =>
                        Date.parse(b.evaluated_at) - Date.parse(a.evaluated_at),
                    )
                    .slice(0, 6)
                    .reverse()
                    .map((x) => ({
                      label: new Date(x.evaluated_at).toLocaleDateString(
                        getLocale(),
                      ),
                      value: x.score,
                    }))}
                />
              ))}

            <div
              hidden={business && ledger !== "cases"}
              className="mt-loan-cases"
            >
              {loanRows}
              {business && cases.isSuccess && showChart && (
                <Distribution
                  title={msg("本页借款本金")}
                  headingUnit="ISK"
                  points={rows
                    .slice()
                    .reverse()
                    .map((x) => ({
                      label: "#" + x.id + " · " + loanTerm(x),
                      value: x.principal_minor / 100,
                    }))}
                />
              )}
            </div>
            {business && (
              <aside hidden={ledger === "cases"} data-ledger={ledger}>
                <Panel title={msg("我的担保邀请")}>
                  {guarantees.isError ? (
                    <Failure
                      error={guarantees.error}
                      retry={() => void guarantees.refetch()}
                    />
                  ) : guarantees.isPending ? (
                    <Loading />
                  ) : guarantees.data.items.length ? (
                    <div className="loan-contributions">
                      {guarantees.data.items.map((item) => (
                        <GuaranteeInvite
                          key={item.id}
                          item={item}
                          csrf={csrf}
                          onDone={refresh}
                        />
                      ))}
                    </div>
                  ) : (
                    <p>{msg("暂无担保邀请")}</p>
                  )}
                </Panel>
                <Panel title={msg("出借记录")}>
                  {contributions.isError ? (
                    <Failure
                      error={contributions.error}
                      retry={() => void contributions.refetch()}
                    />
                  ) : contributions.isPending ? (
                    <Loading />
                  ) : contributions.data.items.length ? (
                    <div className="loan-deposit-list" role="list">
                      {contributions.data.items.map((item) => (
                        <ContributionRow
                          key={item.id}
                          item={item}
                          csrf={csrf}
                          officers={officers}
                          characters={chars}
                          onDone={refresh}
                        />
                      ))}
                    </div>
                  ) : (
                    <p>{msg("暂无出借记录")}</p>
                  )}
                </Panel>
              </aside>
            )}
          </div>
          {summary &&
            (context.administrator || context.can_manage_pool) &&
            pool && (
              <Panel title={msg("整体借贷信息")}>
                <dl className="ms-metrics">
                  {total(msg("可放贷余额"), pool.available_minor)}
                  {total(msg("资金池余额"), pool.cash_minor)}
                  {total(msg("累计放款本金"), pool.disbursed_minor)}
                  {total(msg("已预留本金"), pool.reserved_minor)}
                  {total(msg("待核验入金"), pool.pending_minor)}
                </dl>
              </Panel>
            )}
        </>
      )}
    </div>
  );
}

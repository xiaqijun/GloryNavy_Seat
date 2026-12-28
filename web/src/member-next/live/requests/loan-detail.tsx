import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { FormSelect } from "@/components/ui/form-select";
import { useToast } from "@/components/ui/toast-context";
import { msg, getLocale } from "@/lib/i18n";
import { LoanPayment } from "@/modules/loan/payment-panel";
import { getContracts, type Contract } from "@/modules/eve/contracts-api";
import * as api from "@/modules/loan/api";
import { CollateralItems, InstallmentList } from "@/modules/loan/case-detail";
import { selectedOfficer } from "@/modules/loan/selected-officer";
import { Button } from "../../ui";
import { Failure, Loading } from "../shared";
import {
  useLoanCharacters,
  useLoanContext,
  useLoanWrite,
  type LoanWrite,
} from "./loan-common";
import {
  matchesHandoff,
  mayCancelFunding,
  money,
  type FundingCorp,
} from "./loan-rules";
import { LoanSecurity } from "./loan-security";
import { canAnswerInvitation } from "./loan-validation";

type RecordData =
  | { kind: "loan"; data: api.CaseDetail }
  | { kind: "contribution"; data: api.Contribution }
  | { kind: "guarantee"; data: api.Guarantee };
type Props = {
  record: RecordData;
  user: string;
  csrf: string;
  onSuccess: (id?: string) => void;
  onBusyChange?: (busy: boolean) => void;
  lenderCorporations?: FundingCorp[];
};
type Operation = { user: string; csrf: string; action: LoanWrite };
type Confirm = {
  label: string;
  description: string;
  commit: () => Promise<{ id: string }>;
  positive?: boolean;
};

const labels: Record<string, string> = {
  proposed: msg("待核验"),
  approved: msg("已批准"),
  held: msg("抵押中"),
  released: msg("已释放"),
  disputed: msg("有异议"),
  invited: msg("待确认"),
  accepted: msg("已接受"),
  active: msg("生效中"),
  rejected: msg("已拒绝"),
  paid: msg("已还清"),
  cancelled: msg("已取消"),
};

export function LoanActions(props: Props) {
  const { record, user } = props;
  const item = record.kind === "loan" ? record.data.case : record.data;
  const owner =
    record.kind === "loan"
      ? record.data.case.borrower_account_id
      : record.kind === "contribution"
        ? record.data.account_id
        : record.data.guarantor_account_id;
  if (owner !== user) return null;
  // Key the confirmation to its source and version, including pending delivery records.
  const pledgeVersions =
    record.kind === "loan"
      ? record.data.collateral_requests?.map((r) => [r.id, r.version, r.state])
      : [];
  return (
    <Actions
      {...props}
      key={JSON.stringify([
        user,
        record.kind,
        item.id,
        item.state,
        item.version,
        pledgeVersions,
      ])}
    />
  );
}

function Actions({
  record,
  user,
  csrf,
  onSuccess,
  onBusyChange,
  lenderCorporations = [],
}: Props) {
  const action = useLoanWrite(() => onSuccess(), onBusyChange);
  const [confirm, setConfirm] = useState<Confirm>();
  const operation = { user, csrf, action };
  const ask = (value: Confirm) => {
    if (!action.busy) {
      action.clear();
      setConfirm(value);
    }
  };
  const info = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (confirm) info.current?.scrollIntoView?.({ block: "nearest" });
  }, [confirm]);
  const canCancel =
    record.kind === "contribution" &&
    mayCancelFunding(record.data, user, lenderCorporations);
  if (record.kind === "guarantee" && !canAnswerInvitation(record.data, user))
    return null;
  return (
    <div className="ac-loan-actions">
      {confirm && (record.kind !== "contribution" || canCancel) ? (
        <div className="ac-decision" ref={info}>
          <h3>{confirm.label}</h3>
          <p>{confirm.description}</p>
          <div className="ac-loan-buttons">
            <Button
              variant="outline"
              disabled={action.busy}
              onClick={() => {
                action.clear();
                setConfirm(undefined);
              }}
            >
              {msg("返回")}
            </Button>
            <Button
              disabled={action.busy}
              variant={confirm.positive ? "default" : "destructive"}
              onClick={() => void action.run(confirm.commit)}
            >
              {confirm.label}
            </Button>
          </div>
        </div>
      ) : record.kind === "loan" ? (
        <>
          <LoanPayment detail={record.data} user={user} csrf={csrf} busy={action.busy} onBusyChange={onBusyChange} />
          <Borrower {...operation} detail={record.data} ask={ask} />
        </>
      ) : record.kind === "guarantee" ? (
        <Decision {...operation} item={record.data} ask={ask} />
      ) : (
        record.data.state === "pending" && (
          <Funding
            {...operation}
            item={record.data}
            corporations={lenderCorporations}
            ask={ask}
            canCancel={canCancel}
          />
        )
      )}
      {action.alert}
    </div>
  );
}

function Decision({
  item,
  action,
  csrf,
  ask,
}: Operation & { item: api.Guarantee; ask: (value: Confirm) => void }) {
  const decide = (state: "accepted" | "rejected") =>
    api.decideGuarantee(csrf, item.id, { state, version: item.version });
  return (
    <div className="ac-loan-buttons">
      <Button
        variant="outline"
        disabled={action.busy}
        onClick={() =>
          ask({
            label: msg("确认拒绝"),
            description: msg("拒绝后，借款人可重新邀请其他担保人。"),
            commit: () => decide("rejected"),
          })
        }
      >
        {msg("拒绝")}
      </Button>
      <Button
        disabled={action.busy}
        onClick={() =>
          ask({
            label: msg("确认接受"),
            positive: true,
            description: msg(
              "接受后将占用 {0} 担保额度。",
              money(item.amount_minor),
            ),
            commit: () => decide("accepted"),
          })
        }
      >
        {msg("接受担保")}
      </Button>
    </div>
  );
}

function Memo({ value }: { value: string }) {
  const toast = useToast();
  return (
    <div>
      <dt>{msg("合同备注")}</dt>
      <dd className="ac-contract-note">
        <code>{value}</code>
        <Button
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              toast.success(msg("合同备注已复制"));
            } catch {
              toast.error(msg("请手动复制合同备注"));
            }
          }}
        >
          <Copy size={15} />
          {msg("复制合同备注")}
        </Button>
      </dd>
    </div>
  );
}

function Funding({
  item,
  corporations,
  canCancel,
  user,
  csrf,
  action,
  ask,
}: Operation & {
  item: api.Contribution;
  corporations: FundingCorp[];
  canCancel: boolean;
  ask: (value: Confirm) => void;
}) {
  const [selection, select] = useState("");
  const context = useLoanContext(user);
  const corporation = item.lender_kind === "corporation";
  const payer = corporation
    ? corporations.find((c) => c.id === item.corporation_id)?.name ||
      msg("军团 #{0}", item.corporation_id)
    : item.source_character_name || "#" + item.source_character_id;
  const choices = (context.data?.loan_officers ?? []).filter(
    (c) => corporation || c.id !== item.source_character_id,
  );
  return (
    <>
      <dl>
        <div>
          <dt>{msg("合同类型")}</dt>
          <dd>{msg("物品交换 · 无物品")}</dd>
        </div>
        <div>
          <dt>{msg("付款方")}</dt>
          <dd>{payer}</dd>
        </div>
        <div>
          <dt>{msg("支付金额")}</dt>
          <dd>{money(item.amount_minor)}</dd>
        </div>
        <div>
          <dt>{msg("收取金额")}</dt>
          <dd>{money(0)}</dd>
        </div>
        <div className="ac-officer">
          <dt>{msg("接收角色")}</dt>
          <dd>
            {context.isPending ? (
              msg("正在读取")
            ) : context.isError ? (
              <Button variant="link" onClick={() => void context.refetch()}>
                {msg("重试")}
              </Button>
            ) : choices.length ? (
              <FormSelect
                label={msg("接收角色")}
                value={selectedOfficer(choices, selection)?.id ?? ""}
                onValueChange={select}
                options={choices.map((c) => ({
                  value: c.id,
                  label: c.is_main ? msg("{0}（主角色）", c.name) : c.name,
                }))}
              />
            ) : (
              msg("暂无可用贷款专员")
            )}
          </dd>
        </div>
        <Memo value={"GNV-LOAN-DEPOSIT-" + item.id} />
      </dl>
      {context.isError && <p role="alert">{context.error.message}</p>}
      {canCancel && (
        <div className="ac-loan-buttons">
          <Button
            variant="outline"
            disabled={action.busy}
            onClick={() =>
              ask({
                label: msg("确认取消"),
                description: msg("请确认尚未交付入金合同。"),
                commit: () =>
                  api.cancelContribution(csrf, item.id, {
                    version: item.version,
                  }),
              })
            }
          >
            {msg("取消出借")}
          </Button>
        </div>
      )}
    </>
  );
}

function Borrower({
  detail,
  ask,
  ...operation
}: Operation & { detail: api.CaseDetail; ask: (value: Confirm) => void }) {
  const { action, csrf } = operation;
  const { case: item, security } = detail;
  const editable =
    item.state === "submitted" || item.state === "awaiting_acceptance";
  const pending =
    detail.collateral_requests?.filter(
      (r) => r.case_id === item.id && r.state === "awaiting_delivery",
    ) ?? [];
  return (
    <>
      {editable &&
        (!security?.credit_ready ? (
          <p role="status">{msg("信用评估暂不可用，请等待更新后申请保障。")}</p>
        ) : (
          <dl>
            <div>
              <dt>{msg("可用额度")}</dt>
              <dd>{money(security.available_credit_minor)}</dd>
            </div>
            {security.required_minor > 0 && (
              <div>
                <dt>{msg("本单所需保障")}</dt>
                <dd>{money(security.required_minor)}</dd>
              </div>
            )}
            {security.effective_minor > 0 && (
              <div>
                <dt>{msg("已生效保障")}</dt>
                <dd>{money(security.effective_minor)}</dd>
              </div>
            )}
            {security.pending_minor > 0 && (
              <div>
                <dt>{msg("办理中保障")}</dt>
                <dd>{money(security.pending_minor)}</dd>
              </div>
            )}
          </dl>
        ))}
      {(detail.guarantees.length > 0 || detail.collateral.length > 0) && (
        <dl>
          {detail.guarantees.map((g) => (
            <div key={"g" + g.id}>
              <dt>
                {msg("担保人")} · {labels[g.state] ?? g.state}
              </dt>
              <dd>
                {g.guarantor_character_name ||
                  (g.guarantor_character_id
                    ? "#" + g.guarantor_character_id
                    : g.guarantor_account_id)}{" "}
                · {money(g.amount_minor)}
              </dd>
            </div>
          ))}
          {detail.collateral.map((c) => (
            <div key={"c" + c.id}>
              <dt>
                {msg("已交付抵押物")} · {labels[c.state] ?? c.state}
              </dt>
              <dd>
                {money(c.covered_minor)} · #{c.contract_id}
                {c.items?.length ? (
                  <details>
                    <summary>{msg("物品明细")}</summary>
                    <CollateralItems items={c.items} />
                  </details>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {(editable || item.state === "approved") &&
        pending.map((r) => (
          <Handoff key={r.id} {...operation} request={r} ask={ask} editable={editable} />
        ))}
      {editable &&
        security?.credit_ready &&
        (security.legacy_pending ? (
          <p role="status">
            {msg("请先完成或取消已有待交付物品，再新增保障。")}
          </p>
        ) : (
          security.unallocated_minor > 0 && (
            <LoanSecurity
              key={security.unallocated_minor}
              {...operation}
              item={item}
              gap={security.unallocated_minor}
            />
          )
        ))}
      {!!detail.installments?.length && (
        <details>
          <summary>
            {msg("还款安排")} · {detail.installments.length}
          </summary>
          <InstallmentList
            rows={detail.installments}
            fixedDate={!!item.requested_due_at}
          />
        </details>
      )}
      {item.state === "submitted" && (
        <div className="ac-loan-buttons">
          <Button
            variant="outline"
            disabled={action.busy}
            onClick={() =>
              ask({
                label: msg("确认撤销"),
                description: msg(
                  "撤回将释放担保占用。已在游戏内交付的物品需另行联系专员退还。",
                ),
                commit: () =>
                  api.cancelApplication(csrf, item.id, item.version),
              })
            }
          >
            {msg("撤回申请")}
          </Button>
        </div>
      )}
    </>
  );
}

function Handoff({
  request,
  ask,
  editable,
  ...operation
}: Operation & {
  request: api.CollateralRequest;
  ask: (value: Confirm) => void;
  editable: boolean;
}) {
  const { user, csrf, action } = operation;
  const [link, setLink] = useState(false);
  const owned = useLoanCharacters(user);
  const context = useLoanContext(user);
  const source = owned.data?.find((c) => c.id === request.source_character_id);
  const recipient = context.data?.loan_officers?.find(
    (c) => c.id === request.recipient_character_id,
  );
  return (
    <div className="ac-loan-handoff">
      <strong>{msg("待交付抵押物")}</strong>
      <CollateralItems items={request.items} />
      <dl>
        {!!request.coverage_minor && (
          <div>
            <dt>{msg("抵押额度")}</dt>
            <dd>{money(request.coverage_minor)}</dd>
          </div>
        )}
        <div>
          <dt>{msg("交付角色")}</dt>
          <dd>{source?.name || "#" + request.source_character_id}</dd>
        </div>
        <div>
          <dt>{msg("接收角色")}</dt>
          <dd>{recipient?.name || "#" + request.recipient_character_id}</dd>
        </div>
        <div>
          <dt>{msg("物品交换")}</dt>
          <dd>{msg("支付 0 ISK · 收取 0 ISK")}</dd>
        </div>
        <Memo value={request.public_id} />
      </dl>
      <div className="ac-loan-buttons">
        <Button
          disabled={action.busy}
          variant="outline"
          onClick={() =>
            ask({
              label: msg("确认取消"),
                description: editable
                  ? msg("取消后可重新选择物品。若游戏合同已交付，请先联系贷款专员处理退还。")
                  : msg("贷款已批准，取消后无法重新选择物品。若游戏合同已交付，请先联系贷款专员处理退还。"),
              commit: () =>
                api.cancelCollateralRequest(csrf, request.id, request.version),
            })
          }
        >
          {msg("取消待交付")}
        </Button>
        {!link && (
          <Button disabled={action.busy} onClick={() => setLink(true)}>
            {msg("关联已完成合同")}
          </Button>
        )}
      </div>
      {link && <ContractPicker {...operation} request={request} />}
    </div>
  );
}

function ContractPicker({
  user,
  csrf,
  request,
  action,
}: Operation & { request: api.CollateralRequest }) {
  const [selected, select] = useState("");
  const contracts = useQuery({
    queryKey: ["loan", "request-contracts", user, request.id, request.version],
    queryFn: async ({ signal }) => {
      const found: Contract[] = [];
      const seen = new Set<string>();
      let cursor = "";
      do {
        const params = new URLSearchParams({
          type: "item_exchange",
          status: "finished",
        });
        if (cursor) params.set("before", cursor);
        const page = await getContracts(
          { kind: "character", id: request.source_character_id, name: "" },
          params,
          signal,
        );
        found.push(...page.items.filter((c) => matchesHandoff(c, request)));
        cursor = page.next_cursor;
        if (cursor && seen.has(cursor))
          throw new Error(msg("合同分页异常，请重新查询"));
        seen.add(cursor);
      } while (cursor);
      return found;
    },
    refetchOnWindowFocus: false,
    retry: false,
  });
  if (contracts.isPending) return <Loading />;
  if (contracts.isError)
    return (
      <Failure error={contracts.error} retry={() => void contracts.refetch()} />
    );
  const ready =
    !action.busy &&
    !contracts.isFetching &&
    contracts.data.some((c) => c.id === selected);
  return (
    <div className="ac-loan-link">
      {contracts.data.length ? (
        <FormSelect
          searchable
          required
          label={msg("交付合同")}
          value={selected}
          onValueChange={select}
          disabled={action.busy || contracts.isFetching}
          placeholder={msg("请选择已完成合同")}
          options={contracts.data.map((c) => ({
            value: c.id,
            label:
              "#" +
              c.id +
              " · " +
              (c.title ||
                new Date(c.date_completed).toLocaleDateString(getLocale())),
          }))}
        />
      ) : (
        <p role="status">
          {msg(
            "暂无匹配方向的已完成合同。请完成游戏交付，等待合同同步后刷新。",
          )}
        </p>
      )}
      <div className="ac-loan-buttons">
        <Button
          disabled={action.busy || contracts.isFetching}
          variant="outline"
          onClick={() => {
            select("");
            void contracts.refetch();
          }}
        >
          {msg("刷新合同")}
        </Button>
        <Button
          disabled={!ready}
          onClick={() => {
            if (!ready) return;
            void action.run(() =>
              api.createCollateral(csrf, request.case_id, {
                request_id: request.id,
                owner_account_id: user,
                contract_kind: "character",
                contract_owner_id: Number(request.source_character_id),
                contract_id: Number(selected),
              }),
            );
          }}
        >
          {msg("核验并提交抵押")}
        </Button>
      </div>
    </div>
  );
}

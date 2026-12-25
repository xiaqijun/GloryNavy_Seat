import { useId, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FormSelect } from "@/components/ui/form-select";
import { msg } from "@/lib/i18n";
import * as api from "@/modules/loan/api";
import { RepaymentFields } from "@/modules/loan/repayment";
import {
  initialRepayment,
  repaymentInput,
  type RepaymentChoice,
} from "@/modules/loan/repayment-model";
import {
  parseSecurityAmount,
  parseWholeISK,
} from "@/modules/loan/security-format";
import { Button, Modal } from "../../ui";
import { Failure, Loading } from "../shared";
import { CashField } from "./loan-cash";
import { poolIssue, submitNewLoan } from "./loan-validation";
import { useLoanCharacters, useLoanContext, useLoanWrite } from "./loan-common";
import {
  availableGap,
  money,
  scheduleIssue,
  validId,
  type FundingCorp,
} from "./loan-rules";

type Props = {
  kind: "loan" | "contribution";
  user: string;
  csrf: string;
  initial: URLSearchParams;
  onClose: () => void;
  onBack: () => void;
  onSuccess: (id?: string) => void;
  draft: unknown;
  onDraft: (value: unknown) => void;
  availableCredit: number | null;
  lenderCorporations: FundingCorp[];
};
type Draft = {
  kind: Props["kind"];
  user: string;
  character: string;
  amount: string;
  repayment: RepaymentChoice;
  source: string;
};

export function LoanCompose({
  kind,
  user,
  csrf,
  initial,
  onClose,
  onBack,
  onSuccess,
  draft,
  onDraft,
  availableCredit,
  lenderCorporations,
}: Props) {
  const id = useId();
  const previous = draft as Draft | undefined;
  const saved =
    previous?.kind === kind && previous.user === user ? previous : undefined;
  const borrowing = kind === "loan";
  const [character, setCharacter] = useState(
    saved?.character ??
      initial.get("character") ??
      initial.get("character_id") ??
      "",
  );
  const [amount, setAmount] = useState(saved?.amount ?? "");
  const [repayment, setRepayment] = useState(
    saved?.repayment ?? initialRepayment,
  );
  const [source, setSource] = useState(saved?.source ?? "personal");
  const client = useQueryClient();
  const [unknown, setUnknown] = useState(false);
  const ctx = useLoanContext(user);
  const owned = useLoanCharacters(user);
  const action = useLoanWrite(onSuccess);
  const characters = owned.data ?? [];
  if (!character && characters[0]) setCharacter(characters[0].id);
  const validOwner =
    validId(character) && characters.some((c) => c.id === character);
  const pool = ctx.data?.pools.find(
    (p) => p.is_shared && p.state === "open" && validId(p.id),
  );
  const approvedSources = lenderCorporations.filter((c) => validId(c.id));
  const isCorp = !borrowing && source !== "personal";
  const validSource = !isCorp || approvedSources.some((c) => c.id === source);
  const minor = borrowing ? parseSecurityAmount(amount) : parseWholeISK(amount);
  const gap = availableGap(minor, availableCredit);
  const minimum = Number(pool?.config?.min_principal_minor);
  const amountIssue = !amount
    ? ""
    : minor === null
      ? borrowing
        ? msg("请输入大于零的金额，最多两位小数")
        : msg("请输入正整数 ISK")
      : borrowing && minor < minimum
        ? msg("最低借款金额为 {0}", money(minimum))
        : "";
  const scheduleError = borrowing && pool ? scheduleIssue(repayment, pool) : "";
  const ruleError = borrowing && pool ? poolIssue(pool, user) : "";
  const valid =
    !unknown &&
    !ruleError &&
    ctx.isSuccess &&
    owned.isSuccess &&
    pool &&
    validOwner &&
    validSource &&
    minor !== null &&
    !amountIssue &&
    !scheduleError;
  const label = borrowing ? msg("接收角色") : msg("出借角色");
  return (
    <Modal
      title={borrowing ? msg("申请借款") : msg("出借资金")}
      className="ac-compose"
      size="form"
      busy={action.busy}
      close={onClose}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={action.busy}
            onClick={() => {
              if (unknown) {
                onClose();
                return;
              }
              onDraft({
                kind,
                user,
                character,
                amount,
                source,
                repayment,
              } satisfies Draft);
              onBack();
            }}
          >
            {unknown ? msg("返回列表") : msg("上一步")}
          </Button>
          <Button
            form={id}
            type="submit"
            disabled={
              !valid || action.busy || ctx.isFetching || owned.isFetching
            }
          >
            {borrowing ? msg("提交申请") : msg("提交出借")}
          </Button>
        </>
      }
    >
      {unknown ? (
        action.alert
      ) : ctx.isError || owned.isError ? (
        <Failure
          error={ctx.error ?? owned.error}
          retry={() => {
            void ctx.refetch();
            void owned.refetch();
          }}
        />
      ) : ctx.isPending || owned.isPending ? (
        <Loading />
      ) : !pool ? (
        <p role="status">{msg("统一贷款池暂不可用")}</p>
      ) : ruleError ? (
        <p role="status">{ruleError}</p>
      ) : !characters.length ? (
        <p role="status">{msg("当前账号没有可用的绑定角色")}</p>
      ) : (
        <form
          className="ac-compose-form"
          id={id}
          onSubmit={(e) => {
            e.preventDefault();
            if (
              !valid ||
              minor === null ||
              action.busy ||
              ctx.isFetching ||
              owned.isFetching
            )
              return;
            void action.run(() =>
              submitNewLoan(
                () =>
                  borrowing
                    ? api.createApplication(csrf, {
                        pool_id: Number(pool.id),
                        borrower_character_id: Number(character),
                        principal_minor: minor,
                        ...repaymentInput(repayment),
                      })
                    : api.createContribution(csrf, {
                        lender_kind: isCorp ? "corporation" : "personal",
                        source_character_id: Number(character),
                        corporation_id: isCorp ? Number(source) : 0,
                        amount_minor: minor,
                      }),
                () => {
                  setUnknown(true);
                  void client.invalidateQueries({
                    queryKey: ["requests", user],
                  });
                },
              ),
            );
          }}
        >
          <div className="ac-compose-grid">
            <div className="ac-compose-field">
              <span>
                {label}
                <span className="ac-required" aria-hidden="true">
                  *
                </span>
              </span>
              <FormSelect
                label={label}
                required
                value={validOwner ? character : ""}
                placeholder={msg("请选择角色")}
                onValueChange={setCharacter}
                disabled={action.busy}
                options={characters.map((c) => ({
                  value: c.id,
                  label: c.name,
                }))}
              />
              {!validOwner && (
                <small role="alert">{msg("该角色已不可用，请重新选择")}</small>
              )}
            </div>
            <CashField
              label={
                borrowing ? msg("借款金额（ISK）") : msg("出借金额（ISK）")
              }
              disabled={action.busy}
              whole={!borrowing}
              raw={amount}
              onChange={setAmount}
              error={amountIssue}
            />
          </div>
          {borrowing ? (
            <>
              <div className="ac-compose-grid">
                <RepaymentFields value={repayment} onChange={setRepayment} />
                {scheduleError && <p role="alert">{scheduleError}</p>}
              </div>
              <dl className="ac-compose-facts" aria-live="polite">
                <div>
                  <dt>{msg("可用额度")}</dt>
                  <dd>
                    {availableCredit == null
                      ? msg("待评估")
                      : money(availableCredit)}
                  </dd>
                </div>
                {gap !== null && gap > 0 && (
                  <div>
                    <dt>{msg("需担保或抵押")}</dt>
                    <dd>{money(gap)}</dd>
                  </div>
                )}
              </dl>
            </>
          ) : (
            (approvedSources.length > 0 || isCorp) && (
              <div className="ac-compose-field">
                <span>
                  {msg("资金来源")}
                  <span aria-hidden="true" className="ac-required">
                    *
                  </span>
                </span>
                <FormSelect
                  required
                  label={msg("资金来源")}
                  value={validSource ? source : ""}
                  disabled={action.busy}
                  placeholder={msg("请选择")}
                  onValueChange={setSource}
                  options={[
                    { value: "personal", label: msg("个人") },
                    ...approvedSources.map((c) => ({
                      value: c.id,
                      label: msg("军团") + " · " + c.name,
                    })),
                  ]}
                />
                {!validSource && (
                  <small role="alert">
                    {msg("资金来源已不可用，请重新选择")}
                  </small>
                )}
              </div>
            )
          )}
          {action.alert}
        </form>
      )}
    </Modal>
  );
}

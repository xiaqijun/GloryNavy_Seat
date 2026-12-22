import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { ChevronDown, ChevronRight, Landmark } from "lucide-react";
import { msg } from "@/lib/i18n";
import { InstallmentList } from "@/modules/loan/case-detail";
import { CaseRow } from "@/modules/loan/page";
import { securityMoney } from "@/modules/loan/security-format";
import { focusItem, plainKey } from "../../keyboard";
import { Failure, Loading } from "../shared";

type Props = Omit<ComponentProps<typeof CaseRow>, "renderRow" | "inline">;
export function LoanRecord({
  dueDate,
  term,
  ...props
}: Props & {
  dueDate: (item: Props["item"]) => string;
  term: string;
}) {
  const { item, pool } = props;
  const borrower = props.characters.find(
    (c) => c.id === item.borrower_character_id,
  );
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    // Reveal the terms even when the last row is flush with the scroll edge.
    if (expanded)
      button.current
        ?.closest("tr")
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [expanded]);
  const trigger = (
    <button
      type="button"
      className="ms-loan-toggle"
      ref={button}
      aria-expanded={expanded}
      aria-controls={expanded ? id : undefined}
      aria-label={msg("贷款 {0} 明细", item.public_id)}
      onClick={() => setExpanded(!expanded)}
      onKeyDown={(event) => {
        if (!plainKey(event)) return;
        if (event.key === "ArrowRight") setExpanded(true);
        else if (
          event.key === "ArrowLeft" ||
          (expanded && event.key === "Escape")
        )
          setExpanded(false);
        else return;
        event.preventDefault();
      }}
    >
      <span className="ms-loan-icon">
        {expanded ? (
          <ChevronDown size={19} aria-hidden />
        ) : (
          <Landmark size={18} aria-hidden />
        )}
      </span>
      <span className="ms-loan-name">
        <b title={item.public_id}>{msg("借款 #{0}", item.id)}</b>
        <small>
          {borrower?.name || "#" + item.borrower_character_id} · {term}
        </small>
      </span>
    </button>
  );

  const inline: NonNullable<ComponentProps<typeof CaseRow>["inline"]> = (
    query,
  ) => {
    const current = query.data?.case;
    return (
      <tr className="ms-loan-detail" id={id}>
        <td
          colSpan={4}
          onKeyDown={(event) => {
            if (plainKey(event) && event.key === "Escape") {
              event.preventDefault();
              setExpanded(false);
              focusItem(button.current);
            }
          }}
        >
          {query.isError ? (
            <Failure
              error={query.error}
              retry={() => {
                focusItem(button.current);
                void query.refetch();
              }}
            />
          ) : !current ||
            (query.isFetching && current.version !== item.version) ? (
            <Loading />
          ) : (
            <>
              <dl className="ms-loan-terms">
                <div>
                  <dt>{msg("编号")}</dt>
                  <dd>{current.public_id}</dd>
                </div>
                <div>
                  <dt>{msg("出借方")}</dt>
                  <dd>
                    {current.pool_name?.trim() ||
                      pool?.name?.trim() ||
                      msg("贷款池 #{0}", current.pool_id)}
                  </dd>
                </div>
                <div>
                  <dt>
                    {msg("利息")}
                    {current.requested_due_at &&
                      !current.first_due_at &&
                      msg("（预计）")}
                  </dt>
                  <dd>{securityMoney(current.interest_minor)}</dd>
                </div>
                <div>
                  <dt>{msg("年利率")}</dt>
                  <dd>
                    {current.interest_rate_bps == null
                      ? "—"
                      : `${current.interest_rate_bps / 100}%`}
                  </dd>
                </div>
                <div>
                  <dt>{msg("还款方式")}</dt>
                  <dd>
                    {current.installment_count === 1
                      ? msg("到期一次还清")
                      : msg(
                          "分 {0} 期，每 {1} 天还款",
                          current.installment_count,
                          current.interval_days,
                        )}
                  </dd>
                </div>
                <div>
                  <dt>
                    {msg("总应还")}
                    {current.requested_due_at &&
                      !current.first_due_at &&
                      msg("（预计）")}
                  </dt>
                  <dd>{securityMoney(current.total_due_minor)}</dd>
                </div>
                <div>
                  <dt>{msg("还款日期")}</dt>
                  <dd>{dueDate(current)}</dd>
                </div>
              </dl>
              <InstallmentList
                rows={query.data?.installments ?? []}
                fixedDate={!!current.requested_due_at}
              />
            </>
          )}
        </td>
      </tr>
    );
  };
  return (
    <CaseRow
      {...props}
      inline={expanded ? inline : undefined}
      renderRow={({ status, show, cancel, busy }) => (
        <tr className="ms-record">
          <td>{trigger}</td>
          <td className="ms-principal">
            {securityMoney(item.principal_minor)}
          </td>
          <td className="ms-status">
            <span data-state={item.state}>{status}</span>
          </td>
          <td className="ms-actions">
            <div>
              {cancel && (
                <button type="button" disabled={busy} onClick={cancel}>
                  {msg("撤销申请")}
                </button>
              )}
              <button
                type="button"
                className="ms-view"
                aria-label={msg("查看详情")}
                title={msg("查看详情")}
                aria-haspopup="dialog"
                onClick={show}
              >
                <ChevronRight size={17} aria-hidden />
              </button>
            </div>
          </td>
        </tr>
      )}
    />
  );
}

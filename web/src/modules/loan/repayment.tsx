import { FormInput } from "@/components/ui/form-fields";
import { getLocale, msg } from "@/lib/i18n";
import { FormSelect } from "@/components/ui/form-select";

import { repaymentDateBound, type RepaymentChoice } from "./repayment-model";

export function RepaymentFields({ value, onChange }: { value: RepaymentChoice; onChange: (value: RepaymentChoice) => void }) {
  const update = (patch: Partial<RepaymentChoice>) => onChange({ ...value, ...patch });
  return <>
    <label>{msg("还款方式")}
      <FormSelect
        label={msg("还款方式")}
        value={value.mode}
        onValueChange={(mode) => update({ mode: mode as RepaymentChoice["mode"] })}
        options={[
          { value: "term", label: msg("按期限") },
          { value: "date", label: msg("指定日期") },
          { value: "installments", label: msg("分期还款") },
        ]}
      />
    </label>
    {value.mode === "term" && <>
      <label>{msg("借款期限")}
        <FormSelect
          label={msg("借款期限")}
          value={value.term}
          onValueChange={(term) => update({ term })}
          options={[
            { value: "30", label: msg("1 个月") },
            { value: "90", label: msg("3 个月") },
            { value: "180", label: msg("半年") },
            { value: "365", label: msg("1 年") },
            { value: "custom", label: msg("自定义") },
          ]}
        />
      </label>
      {value.term === "custom" && <label>{msg("借款天数（1–365）")}<FormInput type="number" min="1" max="365" step="1" required value={value.customDays} onChange={e => update({ customDays: e.target.value })} /></label>}
      <p className="loan-dialog-note">{msg("{0} 天，放款后起算，到期一次还清。", value.term === "custom" ? value.customDays || "—" : value.term)}</p>
    </>}
    {value.mode === "date" && <>
      <label>{msg("还款日期")}<FormInput type="date" min={repaymentDateBound(1)} max={repaymentDateBound(365)} required value={value.date} onChange={e => update({ date: e.target.value })} /></label>
      <p className="loan-dialog-note">{msg("到期一次还清，截止当日 23:59:59（北京时间）。")}</p>
      <details className="loan-terms-help"><summary>{msg("计息规则")}</summary><p>{msg("利率在申请时冻结，按实际放款日至还款日计息，至少 1 天；放款前为预计金额，最终金额不超过预计值。")}</p></details>
    </>}
    {value.mode === "installments" && <>
      <label>{msg("期数")}<FormInput type="number" min="2" max="120" step="1" required value={value.count} onChange={e => update({ count: e.target.value })} /></label>
      <label>{msg("间隔天数")}
        <FormSelect
          label={msg("间隔天数")}
          value={value.interval}
          onValueChange={(interval) => update({ interval })}
          options={[1, 3, 7, 14, 30].map((days) => ({
            value: String(days), label: msg("{0} 天", days),
          }))}
        />
      </label>
      <p className="loan-dialog-note">{msg("放款后按所选间隔还款。")}</p>
    </>}
  </>;
}

type Terms = { installment_count: number; interval_days: number; first_due_at?: string | null; requested_due_at?: string | null };
export function RepaymentSummary({ item, review = false }: { item: Terms; review?: boolean }) {
  const due = item.requested_due_at || item.first_due_at;
  const method = item.installment_count === 1 ? msg("到期一次还清") : msg("分 {0} 期，每 {1} 天还款", item.installment_count, item.interval_days);
  const label = item.installment_count === 1 ? msg("到期还款时间") : msg("首期还款时间");
  const dueText = due
    ? new Date(due).toLocaleString(getLocale(), item.requested_due_at ? { timeZone: "Asia/Shanghai" } : undefined)
      + (item.requested_due_at ? ` ${msg("（北京时间）")}` : "")
    : msg("放款核验后 {0} 天首次还款", item.interval_days);
  return <>
    {review ? (
      <dl className="rv-repayment">
        <div><dt>{msg("还款方式")}</dt><dd>{method}</dd></div>
        <div><dt>{label}</dt><dd>{dueText}</dd></div>
      </dl>
    ) : <>
      <p>{msg("还款方式")}: {method}</p>
      <p>{due ? `${label}: ${dueText}` : dueText}</p>
    </>}
    {item.requested_due_at && !item.first_due_at && <p>{msg("当前应还金额为预计值，放款核验后按实际借款天数确定，不会超过申请时的预计金额。")}</p>}
  </>;
}

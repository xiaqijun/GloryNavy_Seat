import { useEffect, useRef } from "react";
import { FormChoice } from "@/components/ui/form-choice";
import { FormInput, FormTextArea } from "@/components/ui/form-fields";
import { msg } from "@/lib/i18n";
import * as api from "./api";
import { LossQuotaConfirmation } from "./loss-quota-review";
import type { CaseApproval } from "./use-case-approval";
import "./approval-fields.css";

type Props = {
  kind: string;
  approval: CaseApproval;
  showEstimate?: boolean;
};

export function ApprovalFields({ kind, approval, showEstimate }: Props) {
  const loss = api.activeLossKinds.includes(kind);
  const priceLabel = loss || kind === "alliance" ? msg("核价金额 / ISK") : msg("核准计价基数 / ISK");
  const noteLabel = approval.manual ? msg("人工核价原因") : msg("处理说明");
  const failure = useRef<HTMLParagraphElement>(null);
  // The footer stays visible even when a long evidence list hides the result.
  useEffect(() => {
    if (approval.error) failure.current?.scrollIntoView({ block: "nearest" });
  }, [approval.error, approval.quota.level]);
  return (
    <fieldset className="welfare-approval-fields" disabled={approval.busy}>
      {kind === "solo" && (
        <FormChoice type="checkbox" checked={approval.manual} onChange={approval.setManual}>
          {msg("人工核价")}
        </FormChoice>
      )}
      {approval.editable && (
        <label className="welfare-approval-price">
          {priceLabel}
          <FormInput
            inputMode="decimal"
            required
            value={approval.price}
            onChange={(event) => approval.setPrice(event.target.value)}
            aria-invalid={!!approval.priceError}
          />
        </label>
      )}
      {approval.priceError && <span role="alert">{approval.priceError}</span>}
      {loss && showEstimate && (
        <strong aria-live="polite">
          {msg("核准金额")} {approval.award > 0 ? `${api.money(approval.award)} ISK` : "—"}
        </strong>
      )}
      {kind === "capital" && (
        <strong>{msg("预计补贴：")} {api.awardPreview(kind, approval.price, false)} ISK</strong>
      )}
      {loss && <LossQuotaConfirmation review={approval.quota} />}
      <FormTextArea
        rows={1}
        aria-label={noteLabel}
        placeholder={approval.manual ? noteLabel : msg("备注（选填）")}
        required={approval.manual}
        maxLength={1000}
        value={approval.note}
        onChange={(event) => approval.setNote(event.target.value)}
      />
      {approval.error && <p role="alert" ref={failure}>{approval.error}</p>}
    </fieldset>
  );
}

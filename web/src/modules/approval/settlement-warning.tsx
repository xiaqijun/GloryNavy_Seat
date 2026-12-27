import { RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormChoice } from "@/components/ui/form-choice";
import { msg } from "@/lib/i18n";
import { amount, contractDate, contractStatuses } from "@/modules/eve/contracts-api";
import type { DuplicateCheck } from "@/modules/welfare/settlement-safety";

const reasons = {
  total: msg("总额相符"),
  partial: msg("单笔金额相符"),
  items: msg("物品相符"),
  reference: msg("结算编号相符"),
};

export function SettlementWarning({
  check, checked, onChange, refresh, busy, confirmable,
}: {
  check?: DuplicateCheck;
  checked: boolean;
  onChange: (checked: boolean) => void;
  refresh: () => void;
  busy: boolean;
  confirmable: boolean;
}) {
  const candidates = check?.candidates ?? [];
  const warning = check?.state === "source_conflict" ? msg("关联单据已有发放记录，禁止重复发放")
    : candidates.some(c => c.match === "reference") ? msg("已找到同编号合同，请勿重复发放")
    : candidates.length ? msg("发现疑似发放合同")
    : msg("合同排查未完成");
  return (
    <section className="approval-duplicate-check" aria-label={msg("合同排查")}>
      <div>
        <strong role="status"><TriangleAlert size={16} aria-hidden="true" />{warning}</strong>
        <Button variant="outline" disabled={busy} onClick={refresh}>
          <RefreshCw size={14} aria-hidden="true" />{msg("重新排查")}
        </Button>
      </div>
      {candidates.length > 0 && (
        <ul>
          {candidates.map(c => (
            <li key={c.contract_id}>
              <div>
                <strong>#{c.contract_id}</strong>
                <span>{Object.hasOwn(contractStatuses, c.status) ? contractStatuses[c.status] : c.status}</span>
                <span>{reasons[c.match]}</span>
                <strong>{amount(c.reward)} ISK</strong>
              </div>
              <div>
                <span>{c.title.trim() || msg("未填合同描述")}</span>
                <time dateTime={c.issued_at}>{contractDate(c.issued_at)}</time>
              </div>
              <div>
                <span>{msg("发起人")} #{c.issuer_id}</span>
                <span>{msg("接收人")} #{c.recipient_id}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {check?.truncated
        ? <p>{msg("排查范围有限，请核对游戏内记录")}</p>
        : check?.state === "incomplete" && candidates.length > 0 && <p>{msg("合同排查未完成")}</p>}
      {confirmable && (
        <FormChoice type="checkbox" checked={checked} disabled={busy} onChange={onChange}>
          {msg("已在游戏内核对，确认本批次尚未发放")}
        </FormChoice>
      )}
    </section>
  );
}

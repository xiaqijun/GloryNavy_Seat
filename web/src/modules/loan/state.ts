import { msg } from "@/lib/i18n";

// Approval and lending must describe the same loan in the same terms.
export function loanState(state: string) {
  switch (state) {
    case "submitted": return msg("待审核");
    case "awaiting_acceptance": return msg("待确认条款");
    case "approved": return msg("待放款");
    case "funding": return msg("放款中");
    case "active": return msg("还款中");
    case "defaulted": return msg("已逾期");
    case "settled": return msg("已结清");
    case "rejected": return msg("已驳回");
    case "cancel_requested": return msg("取消待审核");
    case "cancelled": return msg("已取消");
    case "disputed": return msg("有异议");
    default: return msg("待核对");
  }
}

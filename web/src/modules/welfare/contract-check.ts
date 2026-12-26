import { msg } from "@/lib/i18n";

const labels = {
  not_found: msg("尚未找到合同"),
  sync_pending: msg("等待合同同步"),
  sync_error: msg("合同同步异常"),
  reauthorize: msg("授权已失效"),
};

export type ContractCheck = keyof typeof labels;

export function isContractCheck(value: unknown): value is ContractCheck {
  return typeof value === "string" && Object.hasOwn(labels, value);
}

// This detail is only meaningful while the merged contract is unmatched.
export function contractCheckLabel(status?: string, check?: ContractCheck) {
  if (status === "waiting_contract" && check) return labels[check];
}

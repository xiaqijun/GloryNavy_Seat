import { useState } from "react";
import { msg } from "@/lib/i18n";
import { useToast } from "@/components/ui/toast-context";

export function useHandoffCopy(value: string, verify?: () => Promise<boolean>) {
  const toast = useToast();
  const [status, setStatus] = useState<"idle" | "checking" | "copied" | "failed">("idle");

  async function copy(button: HTMLButtonElement) {
    if (verify) {
      setStatus("checking");
      const allowed = await verify().catch(() => false);
      setStatus("idle");
      if (!button.isConnected || button.closest("[hidden], [inert]")) return;
      if (!allowed) {
        toast.error(msg("合同信息已变化，请重新核对"));
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
      toast.success(msg("已复制"));
    } catch {
      setStatus("failed");
    }
  }

  return { status, copy };
}

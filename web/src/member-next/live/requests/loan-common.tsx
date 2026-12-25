import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { APIError } from "@/lib/http";
import { getCharacters } from "@/modules/identity/api";
import * as api from "@/modules/loan/api";
import { msg } from "@/lib/i18n";
import "./loan-actions.css";

export function useLoanContext(user: string) {
  return useQuery({
    queryKey: ["loan", "context", user],
    queryFn: ({ signal }) => api.context(signal),
    staleTime: 30000,
  });
}
export function useLoanCharacters(user: string) {
  return useQuery({
    queryKey: ["identity", "characters", user],
    queryFn: ({ signal }) => getCharacters(signal),
    staleTime: 30000,
    select: (data) =>
      data.characters
        .filter((c) => c.status === "active")
        .sort((a, b) => Number(b.is_main) - Number(a.is_main)),
  });
}

type MutationResult = { id: string };
export function useLoanWrite(
  saved: (id?: string) => void,
  notify?: (busy: boolean) => void,
) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [error]);
  async function run(operation: () => Promise<MutationResult>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    notify?.(true);
    let result: MutationResult;
    try {
      result = await operation();
      if (!result?.id) throw new Error(msg("提交结果未知，请先刷新记录核对"));
    } catch (reason) {
      // Direct writes bypass the session listener on the mutation cache.
      if (reason instanceof APIError && reason.status === 401) {
        void client.refetchQueries(
          { queryKey: ["identity", "session"], exact: true },
          { cancelRefetch: false },
        );
      }
      setError(
        reason instanceof Error && !(reason instanceof TypeError)
          ? msg(reason.message)
          : msg("提交结果未知，请先刷新记录核对"),
      );
      return;
    } finally {
      lock.current = false;
      setBusy(false);
      notify?.(false);
    }
    saved(result.id);
  }
  return {
    busy,
    run,
    clear: () => setError(""),
    alert: error ? (
      <p ref={errorRef} role="alert">
        {error}
      </p>
    ) : null,
  };
}
export type LoanWrite = ReturnType<typeof useLoanWrite>;

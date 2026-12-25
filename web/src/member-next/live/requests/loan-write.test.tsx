import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { LoanWriteError } from "@/modules/loan/api";
import { useLoanWrite, type LoanWrite } from "./loan-common";

it("rechecks the active session on a direct 401 without resubmitting the loan", async () => {
  const client = new QueryClient();
  const refresh = vi.spyOn(client, "refetchQueries");
  const save = vi.fn();
  const actions: LoanWrite[] = [];
  function Probe() {
    actions.push(useLoanWrite(save));
    return null;
  }
  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>,
  );
  const write = vi
    .fn()
    .mockRejectedValueOnce(
      new LoanWriteError("denied", 403, "req-a", "loan_forbidden"),
    )
    .mockRejectedValueOnce(
      new LoanWriteError("session expired", 401, "req-b", "unauthenticated"),
    );
  await actions[0].run(write);
  expect(refresh).not.toHaveBeenCalled();
  await actions[0].run(write);
  expect(refresh).toHaveBeenCalledExactlyOnceWith(
    { queryKey: ["identity", "session"], exact: true },
    { cancelRefetch: false },
  );
  expect(write).toHaveBeenCalledTimes(2);
  expect(save).not.toHaveBeenCalled();
});

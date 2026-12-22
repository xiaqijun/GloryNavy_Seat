import { lazy, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Calculator } from "lucide-react";
import { msg } from "@/lib/i18n";
import { Button, DetailDrawer, Select } from "../../ui";
import { useMinute } from "../corporation/hooks";
import {
  estimateContract,
  type ContractSide,
  type Appraisal as Result,
} from "@/modules/market/api";
import { title, type Contract, type Owner } from "@/modules/eve/contracts-api";
import type { Session } from "@/modules/identity/api";
import type { Valuation } from "./appraisal";
import { canEstimate } from "./rules";
import { ContractDays } from "./contract-days";
import "./services.css";
const Contracts = lazy(() =>
  import("@/modules/eve/contracts-page").then((m) => ({
    default: m.ContractWorkspace,
  })),
);
const Market = lazy(() => import("./appraisal"));
const Courier = lazy(() => import("./courier"));
function ContractEstimate({
  contract,
  owner,
  csrf,
  done,
}: {
  contract: Contract;
  owner: Owner;
  csrf: string;
  done: (result: Result, source: string) => void;
}) {
  const now = useMinute();
  const [side, set] = useState<ContractSide>("included");
  const estimate = useMutation({
    mutationFn: () => estimateContract(csrf, owner, contract.id, side),
  });
  if (!canEstimate(contract, now)) return null;
  return (
    <div className="sv-bar sv-contract-estimate">
      <Select
        label={msg("估价物品范围")}
        value={side}
        onValueChange={(v) => {
          set(v as ContractSide);
          estimate.reset();
        }}
        disabled={estimate.isPending}
        options={[
          { value: "included", label: msg("提供物品") },
          { value: "requested", label: msg("要求物品") },
        ]}
      />
      <Button
        disabled={estimate.isPending}
        onClick={() => {
          if (canEstimate(contract, Date.now()))
            estimate.mutate(undefined, {
              onSuccess: (v) =>
                done(
                  v,
                  title(contract) +
                    " #" +
                    contract.id +
                    " · " +
                    (side === "included" ? msg("提供物品") : msg("要求物品")),
                ),
            });
        }}
      >
        <Calculator size={16} />
        {estimate.isPending ? msg("正在估价…") : msg("估价")}
      </Button>
      {estimate.isError && <p role="alert">{estimate.error.message}</p>}
    </div>
  );
}
// Only the adjacent business routes share drafts. Leaving the group or changing
// account discards them. No cargo or price data is persisted in a URL.
export default function Trade({
  path,
  session,
  market,
  courier,
  contracts,
}: {
  path: string;
  session: Session;
  market: boolean;
  courier: boolean;
  contracts: boolean;
}) {
  const navigate = useNavigate();
  const user = session.user_id,
    csrf = session.csrf_token;
  const [value, update] = useState<Valuation>({ draft: "" });
  const [cargo, change] = useState("");
  if (path === "/contracts")
    return (
      <section className="sv-root sv-contracts">
        <Contracts
          user={user}
          detailPanel={DetailDrawer}
          rows={ContractDays}
          tools={(contract, owner) =>
            market ? (
              <ContractEstimate
                contract={contract}
                owner={owner}
                csrf={csrf}
                done={(result, source) => {
                  update({ ...value, result, source });
                  navigate("/appraisal");
                }}
              />
            ) : null
          }
        />
      </section>
    );
  if (path === "/appraisal")
    return (
      <Market
        user={user}
        csrf={csrf}
        value={value}
        update={update}
        contracts={contracts}
        ship={
          courier
            ? (text) => {
                change(text);
                navigate("/courier");
              }
            : undefined
        }
      />
    );
  return (
    <Courier
      user={user}
      csrf={csrf}
      text={cargo}
      update={change}
      contracts={contracts && market}
    />
  );
}

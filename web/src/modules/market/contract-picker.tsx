import { FormChoice } from "@/components/ui/form-choice";
import { SearchInput } from "@/components/search-input";
import { normalizeSearch } from "@/lib/use-search-draft";
import { canEstimate } from "./contract-eligibility";
import { useState } from "react";
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Modal } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { msg } from "@/lib/i18n";
import { APIError } from "@/lib/http";
import {
  getContractOwners,
  getContracts,
  title,
  amount,
  contractTypes,
  contractDate,
  type Contract,
  type Owner,
} from "@/modules/eve/contracts-api";
import { estimateContract, type Appraisal, type ContractSide } from "./api";

export function ContractPicker({
  user,
  csrf,
  close,
  done,
}: {
  user: string;
  csrf: string;
  close: () => void;
  done: (result: Appraisal, source: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [ownerKey, setOwnerKey] = useState("");
  const owners = useQuery({
    queryKey: ["market", "contract-owners", user],
    queryFn: ({ signal }) => getContractOwners(signal),
  });
  const owner =
    owners.data?.owners.find((o) => `${o.kind}:${o.id}` === ownerKey) ??
    owners.data?.owners[0];
  return (
    <Modal title={msg("从合同估价")} close={close} busy={busy}>
      <div className="market-contract-picker">
        {owners.isPending && <p role="status">{msg("正在读取")}</p>}
        {owners.isError && (
          <p role="alert">
            {owners.error.message}{" "}
            <Button variant="outline" onClick={() => void owners.refetch()}>
              {msg("重试")}
            </Button>
          </p>
        )}
        {owners.data && !owners.data.owners.length && (
          <p role="status">{msg("暂无可查看的合同来源")}</p>
        )}
        {owners.isSuccess && owner && (
          <>
            <Select
              disabled={busy}
              label={msg("合同来源")}
              value={`${owner.kind}:${owner.id}`}
              onValueChange={setOwnerKey}
              options={owners.data!.owners.map((o) => ({
                value: `${o.kind}:${o.id}`,
                label: o.name,
                group:
                  o.kind === "character" ? msg("个人合同") : msg("军团合同"),
              }))}
            />
            <ContractList
              key={`${owner.kind}:${owner.id}`}
              user={user}
              owner={owner}
              csrf={csrf}
              done={done}
              setBusy={setBusy}
            />
          </>
        )}
      </div>
    </Modal>
  );
}

function ContractList({
  user,
  owner,
  csrf,
  done,
  setBusy,
}: {
  setBusy: (busy: boolean) => void;
  user: string;
  owner: Owner;
  csrf: string;
  done: (result: Appraisal, source: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [selectedID, setSelectedID] = useState("");
  const [expired, setExpired] = useState(false);
  const dirty = normalizeSearch(search) !== filter;
  const [side, setSide] = useState<ContractSide>("included");
  const list = useInfiniteQuery({
    queryKey: ["market", "contracts", user, owner.kind, owner.id, filter],
    initialPageParam: "",
    queryFn: async ({ pageParam, signal }) => {
      const page = await getContracts(
        owner,
        new URLSearchParams({
          status: "outstanding",
          q: filter,
          before: pageParam,
        }),
        signal,
      );
      const now = Date.now();
      return {
        ...page,
        items: page.items.filter((c) => canEstimate(c, now)),
      };
    },
    getNextPageParam: (page) => page.next_cursor || undefined,
  });
  // Retain earlier pages only for transient errors. A rejected scope or
  // expired cursor needs a fresh query before allowing selection.
  const retryNext =
    list.isFetchNextPageError &&
    (!(list.error instanceof APIError) ||
      list.error.status >= 500 ||
      list.error.status === 429 ||
      list.error.status === 408);
  const ready = !dirty && (list.isSuccess || retryNext);
  const candidates =
    ready && list.data ? list.data.pages.flatMap((page) => page.items) : [];
  const selected = candidates.find((item) => item.id === selectedID);
  const estimate = useMutation({
    onMutate: () => setBusy(true),
    onSettled: () => setBusy(false),
    mutationFn: (input: { contract: Contract; side: ContractSide }) =>
      estimateContract(csrf, owner, input.contract.id, input.side),
    onSuccess: (result, input) =>
      done(
        result,
        `${title(input.contract)} #${input.contract.id} · ${input.side === "included" ? msg("提供物品") : msg("要求物品")}`,
      ),
  });
  return (
    <>
      <form
        className="market-contract-search"
        onSubmit={(e) => {
          e.preventDefault();
          if (estimate.isPending) return;
          setExpired(false);
          setFilter(normalizeSearch(search));
          setSelectedID("");
          if (!dirty && !list.isFetching) void list.refetch();
          estimate.reset();
        }}
      >
        <SearchInput
          inputMode="search"
          aria-label={msg("搜索合同")}
          placeholder={msg("搜索合同")}
          value={search}
          onChange={(e) => {
            setExpired(false);
            setSearch(e.target.value);
            setSelectedID("");
            estimate.reset();
          }}
          onClear={() => {
            setExpired(false);
            setSearch("");
            setFilter("");
            setSelectedID("");
            estimate.reset();
          }}
          disabled={estimate.isPending}
          maxLength={100}
        />
        <Button
          type="submit"
          variant="outline"
          aria-label={msg("搜索")}
          disabled={estimate.isPending}
        >
          <Search size={18} aria-hidden="true" />
        </Button>
      </form>
      <p className="market-footnote">
        {msg("仅显示未接取且未过期的物品合同；按已同步内容估价。")}
      </p>
      {dirty && <p role="status">{msg("搜索后选择合同")}</p>}
      {!dirty && list.isPending && <p role="status">{msg("正在读取")}</p>}
      {!dirty && list.isError && !retryNext && (
        <p role="alert">
          {list.error.message}{" "}
          <Button variant="outline" onClick={() => void list.refetch()}>
            {msg("重试")}
          </Button>
        </p>
      )}
      {ready && !candidates.length && !list.hasNextPage && (
        <p role="status">{msg("当前没有可选合同")}</p>
      )}
      <fieldset
        className="market-contract-list"
        aria-busy={list.isFetching}
        disabled={!ready || list.isFetching || estimate.isPending}
      >
        <legend className="sr-only">{msg("选择合同")}</legend>
        {candidates.map((c) => (
          <FormChoice
            className={
              selected?.id === c.id
                ? "market-contract-row is-selected"
                : "market-contract-row"
            }
            key={c.id}
            type="radio"
            name="appraisal-contract"
            value={c.id}
            checked={selected?.id === c.id}
            onChange={() => {
              setExpired(false);
              setSelectedID(c.id);
              setSide("included");
              estimate.reset();
            }}
          >
            <span>
              <strong>{title(c)}</strong>
              <small>
                #{c.id} · {contractTypes[c.type]} · {msg("到期")}{" "}
                {contractDate(c.date_expired)}
              </small>
            </span>
            <span className="market-contract-price">{amount(c.price)} ISK</span>
          </FormChoice>
        ))}
      </fieldset>
      {ready && retryNext && <p role="alert">{list.error.message}</p>}
      {ready && list.hasNextPage && (
        <Button
          variant="outline"
          disabled={list.isFetching || estimate.isPending}
          onClick={() => void list.fetchNextPage({ cancelRefetch: false })}
        >
          {list.isFetchingNextPage
            ? msg("正在读取")
            : retryNext ? msg("重试") : msg("加载更多")}
        </Button>
      )}
      <div className="market-contract-actions">
        <Select
          label={msg("估价物品范围")}
          value={side}
          onValueChange={(v) => {
            setSide(v as ContractSide);
            estimate.reset();
          }}
          disabled={estimate.isPending}
          options={[
            { value: "included", label: msg("提供物品") },
            { value: "requested", label: msg("要求物品") },
          ]}
        />
        <Button
          disabled={!selected || list.isFetching || estimate.isPending}
          onClick={() => {
            if (!selected || list.isFetching || estimate.isPending) return;
            if (!canEstimate(selected, Date.now())) {
              setExpired(true);
              setSelectedID("");
              void list.refetch();
              return;
            }
            estimate.mutate({ contract: selected, side });
          }}
        >
          {estimate.isPending ? msg("正在估价…") : msg("估价")}
        </Button>
      </div>
      {expired && (
        <p role="alert">
          {msg("合同已接取、过期或不支持物品估价，请重新选择")}
        </p>
      )}
      {estimate.isError && <p role="alert">{estimate.error.message}</p>}
    </>
  );
}

import { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FormChoice } from "@/components/ui/form-choice";
import { FormInput } from "@/components/ui/form-fields";
import { FormSelect } from "@/components/ui/form-select";
import { msg } from "@/lib/i18n";
import * as api from "@/modules/loan/api";
import { selectedOfficer } from "@/modules/loan/selected-officer";
import {
  collateralSelection,
  quoteCoversSelection,
} from "@/modules/loan/collateral-selection";
import { parseSecurityAmount } from "@/modules/loan/security-format";
import { Button, Segments } from "../../ui";
import { Failure, Loading } from "../shared";
import { CashField } from "./loan-cash";
import {
  useLoanCharacters,
  useLoanContext,
  type LoanWrite,
} from "./loan-common";
import { minorText, money, validId } from "./loan-rules";
import {
  collateralLines,
  maxCollateralItems,
  validAssetCatalog,
  validQuoteData,
} from "./loan-validation";

type Props = {
  user: string;
  csrf: string;
  item: api.Case;
  gap: number;
  action: LoanWrite;
};
type Allocation = Props & {
  raw: string;
  amount: number | null;
  change: (v: string) => void;
};

export function LoanSecurity(props: Props) {
  const [method, setMethod] = useState<"invite" | "asset">("invite");
  const [draft, setDraft] = useState<string | null>(null);
  const raw = draft ?? minorText(props.gap);
  const amount = parseSecurityAmount(raw);
  const allocation = {
    ...props,
    raw,
    amount: amount && amount <= props.gap ? amount : null,
    change: setDraft,
  };
  return (
    <div className="ac-security">
      <div>
        <b>{msg("待分配缺口")}</b>
        <b>{money(props.gap)}</b>
      </div>
      <Segments
        label={msg("补足担保")}
        value={method}
        items={[
          { id: "invite", label: msg("他人担保") },
          { id: "asset", label: msg("物品抵押") },
        ]}
        onChange={(v) => {
          if (!props.action.busy) {
            setMethod(v);
            props.action.clear();
          }
        }}
      />
      {method === "invite" ? (
        <Invite {...allocation} />
      ) : (
        <AssetChooser {...allocation} />
      )}
    </div>
  );
}

function Amount({ raw, amount, change, action }: Allocation) {
  return (
    <CashField
      raw={raw}
      label={msg("本次金额（ISK）")}
      onChange={change}
      disabled={action.busy}
      error={
        amount === null ? msg("请输入不超过剩余缺口的有效金额。") : undefined
      }
    />
  );
}

function Invite(props: Allocation) {
  const { user, item, action, amount, csrf, gap } = props;
  const [candidate, select] = useState("");
  const candidates = useQuery({
    queryKey: ["loan", "guarantee-candidates", user],
    queryFn: ({ signal }) => api.guaranteeCandidates(signal),
    staleTime: 30000,
  });
  if (candidates.isPending) return <Loading />;
  if (candidates.isError)
    return (
      <Failure
        error={candidates.error}
        retry={() => void candidates.refetch()}
      />
    );
  const options = candidates.data.items
    .filter((c) => validId(c.id) && c.account_id !== user)
    .map((c) => ({ value: c.id, label: c.name }));
  if (!options.length) return <p role="status">{msg("暂无可邀请角色")}</p>;
  const enabled =
    options.some((o) => o.value === candidate) &&
    !candidates.isFetching &&
    !action.busy;
  return (
    <>
      <label>
        {msg("担保角色")}
        <FormSelect
          searchable
          value={candidate}
          label={msg("担保角色")}
          options={options}
          placeholder={msg("请选择角色")}
          disabled={action.busy}
          onValueChange={select}
        />
      </label>
      <Amount {...props} />
      <div className="ac-loan-buttons">
        <Button
          disabled={!amount || !enabled}
          onClick={() => {
            if (!amount || !enabled) return;
            void action.run(() =>
              api.createGuarantee(csrf, item.id, {
                guarantor_character_id: Number(candidate),
                amount_minor: gap,
                allocation_minor: amount,
              }),
            );
          }}
        >
          {msg("发送邀请")}
        </Button>
      </div>
    </>
  );
}

function AssetChooser(props: Allocation) {
  const { user, item, action } = props;
  const owned = useLoanCharacters(user);
  const context = useLoanContext(user);
  const [source, setSource] = useState("");
  const [officer, setOfficer] = useState("");
  if (owned.isError || context.isError)
    return (
      <Failure
        error={owned.error ?? context.error}
        retry={() => {
          void owned.refetch();
          void context.refetch();
        }}
      />
    );
  if (owned.isPending || context.isPending) return <Loading />;
  const chars = owned.data;
  if (!chars.length)
    return <p role="status">{msg("当前账号没有可用的绑定角色")}</p>;
  const character =
    source ||
    chars.find((c) => c.id === item.borrower_character_id)?.id ||
    chars[0].id;
  const officers = (context.data.loan_officers ?? []).filter(
    (c) => c.id !== character,
  );
  const recipient = selectedOfficer(officers, officer)?.id ?? "";
  const valid = chars.some((c) => c.id === character) && !!recipient;
  return (
    <>
      <div className="ac-loan-pair">
        <label>
          {msg("物品所属角色")}
          <FormSelect
            label={msg("物品所属角色")}
            value={character}
            options={chars.map((c) => ({ label: c.name, value: c.id }))}
            disabled={action.busy}
            onValueChange={(value) => {
              setSource(value);
              setOfficer("");
              action.clear();
            }}
          />
        </label>
        <label>
          {msg("接收角色")}
          <FormSelect
            label={msg("接收角色")}
            value={recipient}
            disabled={action.busy || officers.length === 0}
            onValueChange={setOfficer}
            placeholder={msg("暂无可用贷款专员")}
            options={officers.map((c) => ({
              label: c.is_main ? msg("{0}（主角色）", c.name) : c.name,
              value: c.id,
            }))}
          />
        </label>
      </div>
      {valid ? (
        <Assets
          key={character}
          {...props}
          character={character}
          recipient={recipient}
          refreshing={owned.isFetching || context.isFetching}
        />
      ) : (
        <p role="status">
          {officers.length
            ? msg("该角色已不可用，请重新选择")
            : msg("暂无可用贷款专员")}
        </p>
      )}
    </>
  );
}

function Assets(
  props: Allocation & {
    character: string;
    recipient: string;
    refreshing: boolean;
  },
) {
  const { user, item, csrf, character, recipient, raw, action, gap, amount } =
    props;
  const [filter, search] = useState("");
  const [limit, more] = useState(30);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const quantityError = useId();
  const assets = useQuery({
    queryKey: ["loan", "collateral-assets", item.id, character, user],
    queryFn: async ({ signal }) => {
      const catalog = await api.collateralAssets(item.id, character, signal);
      if (!validAssetCatalog(catalog, character))
        throw new Error(msg("服务响应格式异常，请联系管理员"));
      return catalog;
    },
    retry: false,
    staleTime: 0,
  });
  const choices = assets.isSuccess ? assets.data.items : [];
  const { picked, location, changed, invalidQuantity, valid } =
    collateralSelection(choices, selected, raw, gap);
  const lines = collateralLines(picked);
  const tooMany = lines > maxCollateralItems;
  const request = {
    character_id: character,
    recipient_character_id: recipient,
    allocation_minor: amount ?? 0,
    items: picked.map((a) => ({
      item_id: a.item_id,
      quantity: selected[a.item_id],
    })),
  };
  const selection =
    valid &&
    !tooMany &&
    amount &&
    !props.refreshing &&
    assets.isSuccess &&
    !assets.isFetching &&
    assets.data.character_id === character
      ? JSON.stringify(request)
      : "";
  const [latest, setLatest] = useState("");
  useEffect(() => {
    const handle = setTimeout(() => setLatest(selection), 250);
    return () => clearTimeout(handle);
  }, [selection]);
  const ready = !!selection && latest === selection;
  const quote = useQuery({
    queryKey: ["loan", "collateral-quote", item.id, user, selection, gap],
    queryFn: async () => {
      const result = await api.quoteCollateral(csrf, item.id, request);
      if (!validQuoteData(result))
        throw new Error(msg("服务响应格式异常，请联系管理员"));
      return result;
    },
    enabled: ready,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 0,
  });
  const estimate =
    ready && quote.isSuccess && !quote.isFetching ? quote.data : undefined;
  const validQuote =
    !!estimate &&
    estimate.required_minor === gap &&
    quoteCoversSelection(estimate, request.allocation_minor);
  if (assets.isPending) return <Loading />;
  if (assets.isError)
    return <Failure error={assets.error} retry={() => void assets.refetch()} />;
  const filtered = choices.filter((a) =>
    [a.name, a.type_id, a.location_id]
      .join(" ")
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  return (
    <>
      <label>
        {msg("搜索物品")}
        <FormInput
          type="search"
          value={filter}
          onChange={(e) => {
            search(e.target.value);
            more(30);
          }}
        />
      </label>
      <fieldset className="ac-assets">
        <legend>
          {msg("抵押物品")} · {msg("已选 {0} 项", picked.length)}
        </legend>
        <div className="ac-loan-assets">
          {filtered.slice(0, limit).map((a) => {
            const checked = Object.hasOwn(selected, a.item_id),
              whole = a.items.length > 1;
            const locked =
              !checked &&
              (Number(a.available) <= 0 ||
                (whole && Number(a.available) < Number(a.quantity)) ||
                (!!location && location !== a.location_id) ||
                picked.length >= 100);
            return (
              <div key={a.item_id}>
                <FormChoice
                  type="checkbox"
                  checked={checked}
                  disabled={locked || action.busy}
                  onChange={(v) => {
                    const next = { ...selected };
                    if (v) next[a.item_id] = whole ? a.quantity : "1";
                    else delete next[a.item_id];
                    setSelected(next);
                    action.clear();
                  }}
                >
                  <span>
                    {a.name || msg("物品 {0}", a.type_id)}
                    <small>
                      {msg("可选 {0} · 位置 {1}", a.available, a.location_id)}
                    </small>
                  </span>
                </FormChoice>
                {checked && (
                  <FormInput
                    type="number"
                    min={1}
                    max={a.available}
                    step={1}
                    disabled={whole || action.busy}
                    aria-label={msg("{0}的数量", a.name || a.type_id)}
                    aria-invalid={invalidQuantity.has(a.item_id)}
                    aria-describedby={
                      invalidQuantity.has(a.item_id) ? quantityError : undefined
                    }
                    value={selected[a.item_id]}
                    onChange={(e) =>
                      setSelected({ ...selected, [a.item_id]: e.target.value })
                    }
                  />
                )}
                {whole && (
                  <details>
                    <summary>
                      {msg("含 {0} 项装配或内容物", a.items.length - 1)}
                    </summary>
                    {a.items
                      .filter((row) => row.item_id !== a.item_id)
                      .map((row, i) => (
                        <p key={row.item_id ?? i}>
                          {row.name || msg("物品 {0}", row.type_id)} ×{" "}
                          {row.quantity}
                        </p>
                      ))}
                  </details>
                )}
              </div>
            );
          })}
          {filtered.length === 0 && (
            <p role="status">
              {filter
                ? msg("没有匹配的物品")
                : msg("暂无可交付的个人物品，请检查角色资产与授权。")}
            </p>
          )}
          {filtered.length > limit && (
            <Button variant="link" onClick={() => more(limit + 30)}>
              {msg("显示更多")}
            </Button>
          )}
        </div>
        {Object.keys(selected).length > 0 && (
          <Button
            variant="link"
            disabled={action.busy}
            onClick={() => {
              setSelected({});
              action.clear();
            }}
          >
            {msg("清空选择")}
          </Button>
        )}
        {changed && <p role="alert">{msg("已选资产发生变化，请重新选择。")}</p>}
        {tooMany && (
          <p role="alert">
            {msg("{0}超出上限", msg("物品数量"))} · {lines} /{" "}
            {maxCollateralItems}
          </p>
        )}
        {invalidQuantity.size > 0 && (
          <p id={quantityError} role="alert">
            {msg("物品数量无效")}
          </p>
        )}
      </fieldset>
      <Amount {...props} />
      <dl aria-live="polite">
        <div>
          <dt>{msg("物品估值")}</dt>
          <dd>{estimate ? money(estimate.valuation_minor) : "—"}</dd>
        </div>
        <div>
          <dt>{msg("折算额度（80%）")}</dt>
          <dd>{estimate ? money(estimate.covered_minor) : "—"}</dd>
        </div>
      </dl>
      {selection && (!ready || quote.isFetching) ? (
        <p role="status">{msg("正在估值")}</p>
      ) : ready && quote.isError ? (
        <div role="alert">
          {quote.error.message}
          <Button variant="link" onClick={() => void quote.refetch()}>
            {msg("重新估值")}
          </Button>
        </div>
      ) : (
        estimate &&
        !validQuote && (
          <p role="alert">
            {estimate.shortfall_minor > 0
              ? msg(
                  "还差 {0} 可抵额度，请增加物品或数量。",
                  money(estimate.shortfall_minor),
                )
              : msg("贷款记录已变化，请刷新后重试")}
          </p>
        )
      )}
      <div className="ac-loan-buttons">
        <Button
          disabled={action.busy || !validQuote}
          onClick={() => {
            if (!validQuote) return;
            void action.run(() =>
              api.createCollateralRequest(csrf, item.id, {
                ...request,
                coverage_minor: gap,
              }),
            );
          }}
        >
          {msg("登记抵押物")}
        </Button>
      </div>
    </>
  );
}

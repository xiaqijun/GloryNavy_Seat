import { useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { FormInput } from "@/components/ui/form-fields";
import { FormChoice } from "@/components/ui/form-choice";
import { Button, Select } from "@/member-next/ui";
import { msg } from "@/lib/i18n";
import { normalizeSearch } from "@/lib/use-search-draft";
import {
  amount,
  getContracts,
  title,
  type Owner,
} from "@/modules/eve/contracts-api";
import { capitalContracts } from "@/modules/welfare/capital-contracts";
import type { Character } from "@/modules/welfare/api";
import { validImage } from "./welfare-data";
import { pilots, requiredMark } from "./welfare-options";

export function Choice({
  label,
  value,
  change,
  options,
  disabled,
  optional,
  placeholder,
}: {
  label: string;
  value: string;
  change: (id: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
  optional?: boolean;
  placeholder?: string;
}) {
  return (
    <div className="ac-compose-field">
      <span>
        {label}
        {!optional && requiredMark}
      </span>
      <Select
        label={label}
        value={value}
        onValueChange={change}
        options={options}
        disabled={disabled || !options.length}
        placeholder={placeholder}
      />
    </div>
  );
}

export function ContractChoice({
  characters,
  pilot,
  choosePilot,
  contract,
  select,
  purchase,
  busy,
}: {
  characters: Character[];
  pilot: string;
  choosePilot: (id: string) => void;
  contract: string;
  select: (id: string) => void;
  purchase: boolean;
  busy: boolean;
}) {
  const [draft, type] = useState("");
  const [query, search] = useState("");
  const [open, toggle] = useState(purchase || !!contract);
  // Preserve the expanded panel, not the previous owner's search.
  const [searchOwner, setSearchOwner] = useState(pilot);
  if (searchOwner !== pilot) {
    setSearchOwner(pilot);
    type("");
    search("");
  }
  const actor = characters.find((p) => p.id === pilot);
  const editing = normalizeSearch(draft) !== query;
  const list = useInfiniteQuery({
    queryKey: [
      "welfare",
      "requests",
      "contracts",
      actor?.account_id,
      pilot,
      purchase,
      query,
    ],
    initialPageParam: "",
    enabled: !!actor && open && !editing,
    queryFn: ({ pageParam, signal }) => {
      const owner: Owner = { kind: "character", id: pilot, name: actor!.name };
      return purchase
        ? capitalContracts(owner, query, pageParam, signal)
        : getContracts(
            owner,
            new URLSearchParams({ q: query, before: pageParam }),
            signal,
          );
    },
    getNextPageParam: (page, pages) =>
      page.next_cursor &&
      !pages.slice(0, -1).some((p) => p.next_cursor === page.next_cursor)
        ? page.next_cursor
        : undefined,
    retry: false,
  });
  const candidates =
    !editing && (list.isSuccess || list.isFetchNextPageError)
      ? list.data.pages.flatMap((p) => p.items)
      : [];
  const options = candidates.map((c) => {
    const isk = c.type === "courier" ? c.reward : c.price;
    return {
      value: c.id,
      label:
        "#" +
        c.id +
        " · " +
        (isk === null ? "" : amount(isk) + " ISK · ") +
        title(c),
    };
  });
  if (contract && !options.some((o) => o.value === contract))
    options.unshift({ value: contract, label: "#" + contract });
  if (!purchase) options.unshift({ value: "", label: msg("不关联") });
  const label = purchase ? msg("已完成的购舰合同") : msg("合同材料（选填）");
  const apply = () => {
    if (editing) {
      select("");
      search(normalizeSearch(draft));
    } else void list.refetch();
  };
  return (
    <>
      {!purchase && (
        <Button
          type="button"
          variant="link"
          className="ac-welfare-link"
          disabled={busy}
          aria-expanded={open}
          onClick={() => {
            toggle(!open);
            if (open) select("");
          }}
        >
          {open ? msg("移除合同材料") : label}
        </Button>
      )}
      {open && (
        <>
          {characters.length > 1 && (
            <Choice
              label={purchase ? msg("购舰角色") : msg("合同角色")}
              value={pilot}
              change={choosePilot}
              options={pilots(characters)}
              disabled={busy}
            />
          )}
          <div className="ac-welfare-search">
            <FormInput
              type="search"
              value={draft}
              disabled={busy}
              maxLength={100}
              placeholder={msg("合同 ID、标题、物品或交易方")}
              aria-label={msg("搜索合同")}
              onChange={(e) => {
                type(e.target.value);
                select("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  apply();
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              disabled={busy || (!editing && list.isFetching)}
              onClick={apply}
            >
              {msg("搜索")}
            </Button>
          </div>
          <Choice
            label={label}
            value={contract}
            change={select}
            optional={!purchase}
            disabled={busy || editing || list.isFetching || !candidates.length}
            options={options}
            placeholder={
              editing
                ? msg("请先搜索")
                : list.isLoading
                  ? msg("正在读取")
                  : !candidates.length
                    ? msg("当前没有可选合同")
                    : msg("请选择")
            }
          />
          {list.isError && !editing && (
            <span role="alert">{list.error.message}</span>
          )}
          {(list.hasNextPage || list.isError) && !editing && (
            <Button
              disabled={busy || list.isFetching}
              type="button"
              variant="link"
              onClick={() => {
                if (list.isError && !list.isFetchNextPageError)
                  void list.refetch();
                else void list.fetchNextPage({ cancelRefetch: false });
              }}
            >
              {list.isError ? msg("重试") : msg("加载更多")}
            </Button>
          )}
        </>
      )}
    </>
  );
}

export function ActivityFields({
  characters,
  crew,
  images,
  update,
  locked,
  limited,
}: {
  characters: Character[];
  crew: string[];
  images: File[];
  locked: boolean;
  update: (crew: string[], images: File[]) => void;
  limited: string[];
}) {
  const [error, warn] = useState("");
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <fieldset className="ac-compose-choices">
        <legend>
          {msg("参与角色")}
          {requiredMark}
        </legend>
        <div>
          {characters.map(({ id, name }) => {
            const selected = crew.includes(id);
            return (
              <FormChoice
                key={id}
                type="checkbox"
                checked={selected}
                disabled={
                  locked ||
                  (!selected && (crew.length >= 20 || limited.includes(id)))
                }
                onChange={(yes) =>
                  update(
                    yes ? [...crew, id] : crew.filter((v) => v !== id),
                    images,
                  )
                }
              >
                {name}
                {limited.includes(id) ? " · " + msg("已达领取上限") : ""}
              </FormChoice>
            );
          })}
        </div>
        {!crew.length && (
          <small role="alert">{msg("请至少选择一个领取角色")}</small>
        )}
      </fieldset>
      <div className="ac-compose-field">
        <span className="ac-field-title">
          {msg("截图凭证")}
          {requiredMark}
          <small>{msg("1–3 张，每张不超过 2 MiB")}</small>
        </span>
        <input
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          hidden
          ref={input}
          aria-label={msg("上传截图")}
          disabled={locked}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (!files.length) return;
            if (files.length + images.length > 3 || !files.every(validImage)) {
              warn(
                msg("最多上传 3 张 JPG、PNG 或 WebP 图片，每张不超过 2 MiB。"),
              );
              return;
            }
            warn("");
            update(crew, [...images, ...files]);
          }}
        />
        {images.map((file, i) => (
          <div className="ac-welfare-search" key={i}>
            <span>{file.name}</span>
            {!locked && (
              <Button
                type="button"
                variant="link"
                aria-label={msg("移除 {0}", file.name)}
                onClick={() => {
                  warn("");
                  update(
                    crew,
                    images.filter((_, index) => index !== i),
                  );
                }}
              >
                {msg("移除")}
              </Button>
            )}
          </div>
        ))}
        {!locked && images.length < 3 && (
          <Button
            type="button"
            variant="outline"
            onClick={() => input.current?.click()}
          >
            {msg("上传截图")}
          </Button>
        )}
        {error && <small role="alert">{error}</small>}
      </div>
    </>
  );
}

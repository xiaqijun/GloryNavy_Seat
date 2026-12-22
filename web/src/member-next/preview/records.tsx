import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { msg } from "@/lib/i18n";
import { useToast } from "@/components/ui/toast-context";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Button, SearchBox, Segments, type ViewState } from "../ui";
import { DataTable, type Column, type SortOrder } from "../table";
import { Badge, Item, RecordDetail, RecordRow } from "./workbench";
import { labels, type Sample } from "./examples";

export function RecordList({ rows }: { rows: Sample[] }) {
  const [params] = useSearchParams();
  const [tab, switchTo] = useState(() =>
    params.get("tab") === "1" ? "1" : params.get("tab") === "2" ? "2" : "0",
  );
  const [q, search] = useState(""),
    [kind, select] = useState(""),
    [page, go] = useState(1);
  const [sort, order] = useState<SortOrder>({
    column: "date",
    descending: true,
  });
  const [status, set] = useState<ViewState>(),
    [detail, show] = useState<Sample>();
  const toast = useToast();
  useEffect(() => {
    if (status !== "loading") return;
    const timer = setTimeout(() => {
      set(undefined);
      toast.success(msg("已刷新模拟记录"));
    }, 750);
    return () => clearTimeout(timer);
  }, [status, toast]);
  const reset = () => {
    search("");
    select("");
    go(1);
  };
  const options = Array.from(
    new Map(rows.map((r) => [r.kind, r.label])),
    ([value, label]) => ({ value, label }),
  );
  const match = rows.filter(
    (r) =>
      String(r.state) === tab &&
      (!kind || kind === r.kind) &&
      [r.name, r.label, r.item, "#" + r.id]
        .join(" ")
        .toLocaleLowerCase()
        .includes(q.trim().toLocaleLowerCase()),
  );
  const sorted = match.sort(
    (a, b) =>
      (sort.descending ? -1 : 1) *
      (sort.column === "amount"
        ? a.value - b.value
        : rows.indexOf(b) - rows.indexOf(a)),
  );
  const columns: Column<Sample>[] = [
    {
      id: "item",
      label: msg("申请内容"),
      width: "25%",
      cell: (r) => <Item item={r} />,
    },
    { id: "name", label: msg("申请人"), width: "13%", cell: (r) => r.name },
    {
      id: "amount",
      label: msg("金额 / 物品"),
      align: "right",
      width: "23%",
      sortable: true,
      cell: (r) => <b>{r.amount}</b>,
    },
    {
      id: "date",
      label: msg("提交时间"),
      width: "18%",
      sortable: true,
      cell: (r) => r.date,
    },
    { id: "status", label: msg("状态"), cell: (r) => <Badge item={r} /> },
    {
      id: "open",
      label: msg("操作"),
      width: "90px",
      align: "right",
      cell: (r) => (
        <Button
          variant="link"
          className="mn-link"
          data-grid-action="open"
          onClick={() => show(r)}
          aria-label={msg("查看记录 {0}", r.id)}
        >
          {msg("查看")}
        </Button>
      ),
    },
  ];
  const size = 7;
  const refreshing = status === "loading";
  return (
    <div className="mn-listview">
      <div className="mn-tools">
        <Segments
          label={msg("申请状态")}
          items={labels.map((label, i) => ({
            label,
            id: String(i),
            count: rows.filter((r) => r.state === i).length,
          }))}
          value={tab}
          onChange={(v) => {
            switchTo(v);
            reset();
          }}
        />
        <div className="mn-options">
          <SearchBox
            label={msg("申请人、编号或物品")}
            value={q}
            onChange={(v) => {
              search(v);
              go(1);
            }}
          />
          <SearchableSelect
            label={msg("业务类型")}
            value={kind}
            onValueChange={(v) => {
              select(v);
              go(1);
            }}
            options={[{ value: "", label: msg("全部类型") }, ...options]}
          />
          <Button
            size="icon"
            variant="outline"
            aria-label={msg("刷新")}
            aria-busy={refreshing}
            disabled={refreshing}
            onClick={() => set("loading")}
          >
            <RefreshCw
              className={refreshing ? "mn-spinner" : undefined}
              size={17}
            />
          </Button>
        </div>
      </div>
      <DataTable
        label={msg("申请记录")}
        columns={columns}
        rows={sorted.slice((page - 1) * size, page * size)}
        rowKey={(r) => r.id}
        page={page}
        size={size}
        total={sorted.length}
        onPage={go}
        sort={sort}
        onSort={(v) => {
          order(v);
          go(1);
        }}
        mobileRow={(r) => <RecordRow item={r} open={() => show(r)} />}
        status={
          refreshing
            ? { state: "loading", title: msg("刷新中") }
            : !sorted.length && (q || kind)
              ? {
                  state: "empty",
                  title: msg("没有匹配的申请"),
                  action: msg("重置筛选"),
                  onAction: reset,
                }
              : undefined
        }
      />
      {detail && <RecordDetail item={detail} close={() => show(undefined)} />}
    </div>
  );
}

import { Distribution } from "../distribution";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, MapPin, RefreshCw } from "lucide-react";
import { apiFetch, getData } from "@/lib/http";
import { msg } from "@/lib/i18n";
import { EveImage } from "@/components/eve-image";
import { IconAction } from "@/components/ui/icon-action";
import { useToast } from "@/components/ui/toast-context";
import { LossStatus, LossEvidence } from "@/modules/welfare/loss-browser";
import { Apply } from "@/modules/welfare/page";
import * as api from "@/modules/welfare/api";
import { Button, Select, SearchBox, StateBlock, DetailDrawer } from "../../ui";
import { DataTable, type Column } from "../../table";
import { Failure, Loading } from "../shared";
import { stamp } from "../ledger";
import { Inspect, Paging } from "./common";
import { useBusinessParams } from "./params";
import { contains, eligible, matchesLoss } from "./records";

type Scope = { corp: string; user: string; csrf: string; context: api.Context };
export function Losses(props: Scope) {
  const { params, patch } = useBusinessParams();
  const pilots = props.context.characters.filter(
    (c) => c.corporation_id === props.corp,
  );
  if (!pilots.length)
    return <StateBlock state="empty" title={msg("没有可用角色")} />;
  const who = params.get("pilot");
  const pilot = who ? pilots.find((c) => c.id === who) : pilots[0];
  if (!pilot)
    return (
      <StateBlock
        state="denied"
        title={msg("当前身份无权查看该页面")}
        action={msg("重置筛选")}
        onAction={() => patch({ pilot: "", km: "" }, true)}
      />
    );
  return <Log {...props} key={pilot.id} pilot={pilot} pilots={pilots} />;
}
function fetchLoss(
  corp: string,
  pilot: string,
  before: string,
  km: string,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({
    corporation_id: corp,
    character_id: pilot,
    before,
    killmail_id: km,
  });
  return getData("/api/v1/welfare/losses?" + query, api.isLossList, signal);
}
function Log(props: Scope & { pilot: api.Character; pilots: api.Character[] }) {
  const { corp, user, csrf, pilot, pilots } = props;
  const { params, patch } = useBusinessParams();
  const [search, filter] = useState("");
  const [kind, setKind] = useState("");
  const [pages, turn] = useState([""]);
  const toast = useToast();
  const cursor = pages[pages.length - 1];
  const id = params.get("km") || "";
  const q = useQuery({
    queryKey: ["welfare", "losses", user, corp, pilot.id, cursor],
    queryFn: ({ signal }) => fetchLoss(corp, pilot.id, cursor, "", signal),
    refetchInterval: 30000,
  });
  const sync = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(
        "/api/v1/eve/sync/characters/" + pilot.id + "/refresh",
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
          body: JSON.stringify({ resource: "killmails" }),
        },
      );
      if (!response.ok)
        throw new Error(
          (await response.json().catch(() => null))?.error?.message ||
            msg("同步请求失败"),
        );
    },
    onSuccess: () => {
      toast.info(msg("已请求同步"));
      void q.refetch();
    },
  });
  const pageRows = q.isSuccess
    ? q.data.items.filter((l) => matchesLoss(l, corp, pilot.id))
    : [];
  const rows = pageRows.filter(
    (loss) =>
      (!kind ||
        loss.reimbursement?.kind === kind ||
        eligible(loss).includes(kind)) &&
      contains(
        search,
        loss.ship_name,
        loss.solar_system_name,
        loss.id,
        pilot.name,
      ),
  );
  const next = q.isSuccess ? q.data.next_cursor : "";
  const open = (l: api.Loss) => patch({ km: l.id, pilot: pilot.id, corp });
  const ship = (l: api.Loss) => (
    <span className="op-item">
      <EveImage kind="type" id={l.ship_type_id} variation="render" />
      <span>
        <b>{l.ship_name || "#" + l.ship_type_id}</b>
        <small>
          KM #{l.id}
          {l.reimbursement?.kind && api.kinds[l.reimbursement.kind]
            ? " · " + api.kinds[l.reimbursement.kind]
            : ""}
        </small>
      </span>
    </span>
  );
  const location = (l: api.Loss) => (
    <span className="op-location">
      <MapPin />
      {l.solar_system_name || "—"}
    </span>
  );
  const columns: Column<api.Loss>[] = [
    {
      id: "ship",
      label: msg("舰船"),
      width: "25%",
      cell: (l) => (
        <button
          className="op-name"
          data-grid-action="open"
          onClick={() => open(l)}
        >
          {ship(l)}
        </button>
      ),
    },
    { id: "pilot", label: msg("角色"), width: "17%", cell: () => pilot.name },
    { id: "system", label: msg("星系"), width: "17%", cell: location },
    {
      id: "when",
      label: msg("损失时间"),
      width: "17%",
      cell: (l) => stamp(l.occurred_at),
    },
    {
      id: "status",
      label: msg("状态"),
      cell: (l) => (l.reimbursement ? <LossStatus loss={l} /> : "—"),
    },
    {
      id: "inspect",
      label: msg("查看"),
      width: "68px",
      cell: (l) => (
        <Inspect label={msg("查看记录 {0}", l.id)} open={() => open(l)} />
      ),
    },
  ];
  const days = new Map<string, number>();
  for (const row of rows) {
    const day = row.occurred_at.slice(0, 10);
    days.set(day, (days.get(day) ?? 0) + 1);
  }
  const metrics = [
    [msg("本页损失"), pageRows.length],
    [msg("可申请"), pageRows.filter((l) => eligible(l).length > 0).length],
    [
      msg("我的申请"),
      pageRows.filter(
        (l) =>
          l.reimbursement?.status === "completed" ||
          l.reimbursement?.status === "processing",
      ).length,
    ],
  ] as const;
  return (
    <div className="op-list mt-losses">
      <div className="mn-card mt-strip" aria-label={msg("本页损失")}>
        {metrics.map(([title, count]) => (
          <div key={title}>
            <span>{title}</span>
            <b>{q.isSuccess ? count : "—"}</b>
          </div>
        ))}
      </div>
      <div className="op-tools">
        <Select
          label={msg("损失角色")}
          value={pilot.id}
          options={pilots.map((c) => ({ value: c.id, label: c.name }))}
          onValueChange={(pilot) => patch({ pilot, km: "" })}
        />
        <SearchBox
          label={msg("本页舰船 / 星系 / KM")}
          value={search}
          onChange={filter}
        />
        <Select
          label={msg("补损类型")}
          value={kind}
          options={[
            { value: "", label: msg("全部类型") },
            ...api.activeLossKinds.map((value) => ({
              value,
              label: api.kinds[value],
            })),
          ]}
          onValueChange={setKind}
        />
        <IconAction
          label={msg("同步击毁记录")}
          onClick={() => sync.mutate()}
          disabled={sync.isPending}
        >
          <RefreshCw size={17} />
        </IconAction>
      </div>
      {sync.isError && <p role="alert">{sync.error.message}</p>}
      {q.isError ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : q.isPending ? (
        <Loading />
      ) : (
        <DataTable
          label={msg("损失记录")}
          columns={columns}
          rows={rows}
          rowKey={(l) => l.id}
          minWidth={720}
          status={
            rows.length
              ? undefined
              : search || kind
                ? {
                    state: "empty",
                    title: msg("暂无符合条件的记录"),
                    action: msg("重置筛选"),
                    onAction: () => {
                      filter("");
                      setKind("");
                    },
                  }
                : { state: "empty", title: msg("暂无已同步的损失记录") }
          }
          mobileRow={(l) => (
            <button
              className="op-mobile"
              data-grid-action="open"
              onClick={() => open(l)}
            >
              {ship(l)}
              <LossStatus loss={l} />
              <ChevronRight />
              {location(l)}
              <small>{stamp(l.occurred_at)}</small>
            </button>
          )}
        />
      )}
      <Paging
        older={
          next && !pages.includes(next)
            ? () => turn([...pages, next])
            : undefined
        }
        newer={pages.length > 1 ? () => turn(pages.slice(0, -1)) : undefined}
      />
      {q.isSuccess && (
        <Distribution
          title={msg("本页损失趋势")}
          points={Array.from(days)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([label, value]) => ({ label, value }))}
        />
      )}
      {id && (
        <Evidence
          key={id}
          {...props}
          id={id}
          close={() => patch({ km: "" }, true)}
        />
      )}
    </div>
  );
}
function Evidence({
  corp,
  user,
  csrf,
  context,
  pilot,
  id,
  close,
}: Scope & { pilot: api.Character; id: string; close: () => void }) {
  const [kind, choose] = useState("");
  const [claim, setClaim] = useState("");
  const client = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["welfare", "losses", user, corp, pilot.id, "detail", id],
    queryFn: ({ signal }) => fetchLoss(corp, pilot.id, "", id, signal),
    enabled: /^[1-9]\d*$/.test(id),
    refetchInterval: claim ? false : 15000,
    refetchOnWindowFocus: !claim,
  });
  const loss = q.isSuccess
    ? q.data.items.find((l) => matchesLoss(l, corp, pilot.id, id))
    : undefined;
  const prices = useQuery({
    queryKey: [
      "welfare",
      "loss-prices",
      user,
      corp,
      pilot.id,
      id,
      loss?.observed_at,
    ],
    enabled: !!loss?.items.length,
    staleTime: 21600000,
    retry: 1,
    queryFn: async ({ signal }) => {
      const query = new URLSearchParams({
        corporation_id: corp,
        character_id: pilot.id,
        killmail_id: id,
      });
      const v = await getData(
        "/api/v1/welfare/losses/prices?" + query,
        api.isLossPrices,
        signal,
      );
      if (v.items.length !== loss?.items.length)
        throw new Error(msg("服务响应格式异常"));
      return v;
    },
  });
  const kinds = loss ? eligible(loss) : [];
  const active = kinds.includes(kind) ? kind : kinds[0];
  if (loss && claim && kinds.includes(claim))
    return (
      <Apply
        initialLoss={loss}
        corp={corp}
        csrf={csrf}
        kind={claim}
        context={context}
        close={() => setClaim("")}
        done={() => {
          toast.success(msg("补损申请已提交"));
          close();
          void client.invalidateQueries({ queryKey: ["welfare"] });
          void client.invalidateQueries({ queryKey: ["approval"] });
        }}
      />
    );
  return (
    <DetailDrawer
      wide
      title={msg("损失记录") + " · KM #" + id}
      close={close}
      footer={
        active ? (
          <>
            <Select
              label={msg("补损类型")}
              value={active}
              options={kinds.map((k) => ({ value: k, label: api.kinds[k] }))}
              onValueChange={choose}
            />
            <Button onClick={() => setClaim(active)}>{msg("申请补损")}</Button>
          </>
        ) : undefined
      }
    >
      {q.isError ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : q.isLoading ? (
        <Loading />
      ) : !loss ? (
        <StateBlock state="empty" title={msg("记录已不可用")} />
      ) : (
        <>
          <div className="op-line">
            <LossStatus loss={loss} />
            {loss.reimbursement?.attendance_event_id &&
              loss.reimbursement.attendance_event_id !== "0" && (
                <span>
                  {msg("关联出勤 #")}
                  {loss.reimbursement.attendance_event_id}
                </span>
              )}
          </div>
          <LossEvidence
            loss={loss}
            pilotName={pilot.name}
            prices={prices.data?.items ?? null}
            priceLoading={prices.isLoading}
            priceError={prices.isError}
          />
          {prices.isError && (
            <Button variant="outline" onClick={() => void prices.refetch()}>
              {msg("重试")}
            </Button>
          )}
        </>
      )}
    </DetailDrawer>
  );
}

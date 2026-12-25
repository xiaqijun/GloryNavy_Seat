import { useEffect, useId, useRef, useState } from "react";
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { FormInput, FormTextArea } from "@/components/ui/form-fields";
import { RewardSummary } from "@/components/reward-summary";
import { APIError, getData } from "@/lib/http";
import { msg } from "@/lib/i18n";
import { Button, Modal } from "@/member-next/ui";
import * as api from "@/modules/welfare/api";
import { capitalCheck, type CapitalCheck } from "@/modules/welfare/capital-api";
import { GrowthStatus } from "@/modules/welfare/growth-status";
import {
  lossApplicationExpired,
  useLossApplicationExpired,
} from "@/modules/welfare/loss-application-window";
import { eligible, matchesLoss } from "../operations/records";
import { pages, validBenefits } from "./data";
import { ActivityFields, Choice, ContractChoice } from "./welfare-fields";
import { pilots, requiredMark } from "./welfare-options";
import {
  claimedActivity,
  hasImageSignature,
  loadPersonalCases,
  matchesApplication,
  occupiedGrowth,
  pendingKey,
  remainingCrew,
  sameActivity,
  startDraft,
  submitActivity,
  usePendingActivity,
  validImage,
  type Benefit,
  type WelfareDraft,
} from "./welfare-data";
import "./welfare-compose.css";

type Props = {
  kind: Benefit;
  user: string;
  csrf: string;
  initial: URLSearchParams;
  draft: unknown;
  onDraft: (value: unknown) => void;
  onClose: () => void;
  onBack: () => void;
  onSuccess: (id?: string) => void;
  showExisting: (id: string) => void;
};

const numberID = /^[1-9]\d{0,18}$/;
const validID = (value: string) =>
  numberID.test(value) && BigInt(value) <= 9223372036854775807n;
const titles: Record<Benefit, string> = {
  srp: msg("军团补损"),
  solo: msg("PVP 补损"),
  growth: msg("成长福利"),
  activity: msg("活动福利"),
  supercarrier: msg("超级航母补贴"),
  titan: msg("泰坦补贴"),
};

function capitalHint(
  state?: CapitalCheck["state"],
  reason?: string,
  kind?: Benefit,
) {
  switch (state) {
    case "closed":
      return msg("未开放");
    case "unbound":
      return msg("请先绑定本军团角色");
    case "contract_invalid":
      if (reason === "items_pending")
        return msg("合同物品尚未同步，请先同步该角色的合同。");
      if (reason === "ship_missing")
        return msg("该合同没有舰船，不能用于旗舰补贴。");
      if (reason === "ship_type" && kind)
        return msg("该合同的舰船不是{0}。", api.kinds[kind]);
      return msg("请核对已完成的个人购舰合同及舰船类型，并确认合同已同步。");
    case "contract_used":
      return msg("该购舰合同已用于补贴申请");
    case "claimed":
      return msg("已领取");
    case "pending":
      return msg("已有申请");
  }
}

function getLosses(
  corp: string,
  pilot: string,
  before: string,
  km: string,
  signal: AbortSignal,
) {
  return getData(
    "/api/v1/welfare/losses?" +
      new URLSearchParams({
        corporation_id: corp,
        character_id: pilot,
        before,
        killmail_id: km,
      }),
    api.isLossList,
    signal,
  );
}

export function WelfareCompose(props: Props) {
  return <Editor key={props.user + ":" + props.kind} {...props} />;
}

function Editor({
  kind,
  user,
  csrf,
  initial,
  draft,
  onDraft,
  onClose,
  onBack,
  onSuccess,
  showExisting,
}: Props) {
  const client = useQueryClient();
  const id = useId();
  const activity = kind === "activity",
    growth = kind === "growth",
    capital = kind === "titan" || kind === "supercarrier",
    loss = kind === "srp" || kind === "solo";
  const pending = usePendingActivity(user);
  const [form, setForm] = useState(() =>
    activity && pending ? pending : startDraft(user, kind, initial, draft),
  );
  const retry = activity && pending?.key === form.key;
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState("");
  const [attempted, setAttempted] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const inFlight = useRef(false);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const locked = busy || retry;
  const change = (changes: Partial<WelfareDraft>) => {
    if (locked) return;
    // Keep the values the pilot saw when editing started. A refresh can
    // reorder characters, projects or killmails while a form is open.
    setForm({ ...current, ...changes, key: crypto.randomUUID() });
    warn("");
  };

  const root = useQuery({
    queryKey: ["welfare", "context", user],
    queryFn: ({ signal }) => api.context("", signal),
    retry: false,
  });
  const mine = root.data?.characters.filter((c) => c.account_id === user) ?? [];
  const corporations =
    root.data?.corporations.filter((c) =>
      mine.some((m) => m.corporation_id === c.id),
    ) ?? [];
  const corp =
    form.corp ||
    mine.find((c) => c.id === form.pilot)?.corporation_id ||
    corporations[0]?.id ||
    "";
  const allowed = corporations.some((c) => c.id === corp);
  const context = useQuery({
    queryKey: ["welfare", "context", user, corp],
    queryFn: ({ signal }) => api.context(corp, signal),
    enabled: allowed,
    retry: false,
  });
  const chars =
    context.data?.characters.filter(
      (c) => c.account_id === user && c.corporation_id === corp,
    ) ?? [];
  const pilot = form.pilot || chars[0]?.id || "";
  const actor = chars.find((p) => p.id === pilot);
  const policies =
    context.data?.policies.filter((p) => p.corporation_id === corp) ?? [];
  const projects = policies.filter(
    (p) => p.kind.startsWith(kind + "_") && p.config.enabled,
  );
  const project =
    growth || activity ? form.project || projects[0]?.kind || "" : kind;
  const policy = policies.find((p) => p.kind === project);
  const available =
    loss ||
    ((activity || growth) && projects.some((p) => p.kind === project)) ||
    (capital && policy?.config.enabled === true);
  const crew = form.crew ?? (actor ? [pilot] : []);
  const participants = chars.filter((p) => crew.includes(p.id));
  const owner =
    participants.find((p) => p.id === form.contractOwner) ?? participants[0];
  const options = pilots(chars);
  const queriesEnabled =
    allowed && (activity ? chars.length > 0 : !!actor) && context.isSuccess;

  const losses = useInfiniteQuery({
    queryKey: ["welfare", "requests", "losses", user, corp, pilot],
    enabled: loss && queriesEnabled,
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      getLosses(corp, pilot, pageParam, "", signal),
    getNextPageParam: (page, pages) =>
      page.next_cursor &&
      !pages.slice(0, -1).some((p) => p.next_cursor === page.next_cursor)
        ? page.next_cursor
        : undefined,
    retry: false,
  });
  const direct = useQuery({
    queryKey: ["welfare", "losses", user, corp, pilot, "detail", form.km],
    enabled: loss && queriesEnabled && validID(form.km),
    retry: false,
    queryFn: ({ signal }) => getLosses(corp, pilot, "", form.km, signal),
  });
  const choices =
    losses.data?.pages
      .flatMap((p) => p.items)
      .filter(
        (l) => matchesLoss(l, corp, pilot) && eligible(l).includes(kind),
      ) ?? [];
  const km = !loss
    ? undefined
    : form.km
      ? direct.isLoading
        ? choices.find((l) => l.id === form.km)
        : direct.data?.items.find((l) => matchesLoss(l, corp, pilot, form.km))
      : choices[0];
  if (km && !choices.some((l) => l.id === km.id)) choices.unshift(km);
  const days = policy?.config.loss_application_days ?? 30;
  const expired = useLossApplicationExpired(km?.occurred_at || "", days);
  const proof = form.proof ?? (km ? msg("ESI 击毁报告 #{0}", km.id) : "");
  const flight = km?.reimbursement?.attendance_event_id;
  const event =
    kind === "srp" ? flight : (form.event ?? (flight === "0" ? "" : flight));
  const invalidEvent = !!event && !validID(event);
  const invalidContract = !!form.contract && !validID(form.contract);
  const growthStatus = useQuery({
    queryKey: [
      "welfare",
      "requests",
      "growth-check",
      user,
      corp,
      pilot,
      project,
      policy?.version,
    ],
    enabled: growth && queriesEnabled && available,
    queryFn: ({ signal }) => api.growthCheck(corp, pilot, project, signal),
    retry: false,
    refetchInterval: 30000,
  });
  const capitalStatus = useQuery({
    queryKey: [
      "welfare",
      "requests",
      "capital-check",
      user,
      corp,
      kind,
      form.contract,
      policy?.version,
    ],
    enabled: capital && queriesEnabled && available && !invalidContract,
    queryFn: ({ signal }) => capitalCheck(corp, kind, form.contract, signal),
    retry: false,
  });
  const purchase = capitalStatus.data?.purchase;
  const recipient =
    capital &&
    !form.pilot &&
    purchase &&
    chars.some((c) => c.id === purchase.character_id)
      ? purchase.character_id
      : pilot;
  const hint = capitalHint(
    capitalStatus.data?.state,
    capitalStatus.data?.reason,
    kind,
  );
  const occupied =
    growth && ["claimed", "pending"].includes(growthStatus.data?.state ?? "");
  const needsHistory = occupied || (activity && !!policy?.config.claim_limit);
  // Subscribe to the center's complete account history. The workbench only
  // reads the first page, so its recent list cannot determine eligibility.
  const history = useQuery({
    queryKey: ["requests", user, "all", "welfare"],
    enabled: queriesEnabled && available && needsHistory,
    staleTime: Infinity,
    retry: false,
    queryFn: ({ signal }) =>
      pages(
        (before) =>
          getData(
            "/api/v1/welfare/requests" + (before ? "?before=" + before : ""),
            validBenefits(user),
            signal,
          ),
        (page) => page.next_cursor,
        signal,
      ),
    select: (parts) =>
      needsHistory
        ? parts.flatMap((page) =>
            page.items.filter(
              (row) =>
                row.account_id === user &&
                (growth
                  ? row.kind.startsWith("growth_")
                  : row.corporation_id === corp &&
                    row.kind === project &&
                    (!retry || !sameActivity(row, form))),
            ),
          )
        : [],
  });
  const records = history.isSuccess ? history.data : [];
  const limited =
    activity && policy
      ? chars
          .filter((c) => claimedActivity(records, policy, c.id))
          .map((c) => c.id)
      : [];
  const existing = capital
    ? capitalStatus.data?.case_id
    : occupied && policy
      ? occupiedGrowth(records, policy)?.id
      : activity && policy
        ? claimedActivity(
            records,
            policy,
            crew.find((v) => limited.includes(v)) ?? "",
          )?.id
        : undefined;

  const failed = [
    root,
    context,
    losses,
    direct,
    capitalStatus,
    growthStatus,
    history,
  ].find((q) => q.isEnabled && q.isError);
  const loading = root.isPending || (allowed && context.isPending);
  const invalidPilot = !activity && !actor;
  const unavailable =
    !allowed ||
    !context.data?.corporations.some((v) => v.id === corp) ||
    !chars.length;
  const ready =
    !busy &&
    !failed &&
    !loading &&
    !unavailable &&
    !invalidPilot &&
    available &&
    !invalidContract &&
    !existing &&
    (loss
      ? !!km &&
        !expired &&
        eligible(km).includes(kind) &&
        !invalidEvent &&
        !direct.isFetching
      : growth
        ? growthStatus.data?.state === "met" && !growthStatus.isFetching
        : capital
          ? capitalStatus.data?.state === "ready" &&
            purchase?.contract_id === form.contract &&
            purchase.character_id === recipient &&
            !capitalStatus.isFetching
          : (!needsHistory || (history.isSuccess && !history.isFetching)) &&
            crew.length > 0 &&
            crew.length <= 20 &&
            crew.length === participants.length &&
            form.images.length > 0 &&
            form.images.length <= 3 &&
            form.images.every(validImage));
  const current: WelfareDraft = {
    ...form,
    corp,
    project,
    pilot: recipient,
    crew,
    km: km?.id ?? form.km,
    contractOwner: owner?.id,
  };
  const refresh = () => {
    for (const queryKey of [["welfare"], ["requests", user], ["approval"]])
      void client.invalidateQueries({ queryKey });
  };
  const saved = async () => {
    const records = await loadPersonalCases(user, corp, project);
    return records.filter((row) => sameActivity(row, current));
  };
  const clearBatch = () => {
    client.setQueryData(pendingKey(user), null);
    onDraft(undefined);
  };
  const submit = async () => {
    if (inFlight.current || !ready) return;
    if (loss && (!proof.trim() || !form.note.trim())) {
      setAttempted(true);
      document
        .getElementById(id + (!proof.trim() ? "-proof" : "-note"))
        ?.focus();
      return;
    }
    if (km && lossApplicationExpired(km.occurred_at, days)) {
      warn(msg("已超过 {0} 天补损申请时限", days));
      return;
    }
    inFlight.current = true;
    setBusy(true);
    warn("");
    try {
      let created: string;
      if (activity) {
        if (
          !retry &&
          !(await Promise.all(current.images.map(hasImageSignature))).every(
            Boolean,
          )
        ) {
          warn(msg("最多上传 3 张 JPG、PNG 或 WebP 图片，每张不超过 2 MiB。"));
          return;
        }
        // A network interruption can arrive after some children were committed.
        // Re-check the same batch, and reuse its request key for missing children.
        const previous = retry ? await saved() : [];
        const missing = remainingCrew(current, previous);
        try {
          created = missing.length
            ? await submitActivity(current, csrf, missing)
            : previous[0].id;
        } catch (e) {
          const records = await saved().catch(() => null);
          const left = remainingCrew(current, records ?? []);
          if (left.length) {
            if (
              retry ||
              !records ||
              records.length > 0 ||
              !(e instanceof APIError && e.status >= 400 && e.status < 500)
            ) {
              const next = { ...current, crew: left };
              client.setQueryData(pendingKey(user), next);
              setForm(next);
              onDraft(next);
            }
            throw e;
          }
          created = records![0].id;
        }
        clearBatch();
      } else {
        const detail = km
          ? {
              synced_loss: true,
              character_id: pilot,
              ship_type_id: km.ship_type_id,
              killmail_id: km.id,
              contract_id: form.contract || "0",
              event_id: event || "0",
              occurred_at: km.occurred_at,
              description: form.note.trim(),
              evidence: proof.trim(),
              alliance: "unknown",
            }
          : growth
            ? { character_id: pilot, description: form.note.trim() }
            : { contract_id: form.contract, description: form.note.trim() };
        const result = await api.post("commands", csrf, {
          request_key: form.key,
          corporation_id: corp,
          action: "apply",
          kind: project,
          detail,
        });
        if (!matchesApplication(result, current))
          throw new Error(msg("返回格式异常，请刷新核对"));
        created = result.id;
      }
      onSuccess(created);
    } catch (e) {
      warn(e instanceof Error ? e.message : msg("提交失败"));
      refresh();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const lossConflict = loss && km && !eligible(km).includes(kind);
  const resetProject = (value: string) =>
    change({
      project: value,
      crew: actor ? [pilot] : [],
      contract: "",
      contractOwner: undefined,
      images: [],
      note: "",
    });
  const changePilot = (value: string) =>
    change({
      pilot: value,
      contract: "",
      km: "",
      proof: undefined,
      event: undefined,
    });
  const badProof = loss && attempted && !proof.trim();
  const badNote = loss && attempted && !form.note.trim();
  return (
    <Modal
      title={titles[kind]}
      close={onClose}
      className="ac-compose"
      busy={busy}
      size="form"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              onDraft(current);
              onBack();
            }}
          >
            {msg("上一步")}
          </Button>
          <Button type="submit" form={id} disabled={!ready}>
            {busy
              ? msg("正在提交")
              : retry
                ? msg("仅重试失败角色")
                : msg("提交申请")}
          </Button>
        </>
      }
    >
      <form
        className="ac-compose-form"
        noValidate
        id={id}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {retry && (
          <div className="ac-conflict" role="status">
            <span>{msg("待重试 {0} 个角色", crew.length)}</span>
            <Button
              type="button"
              variant="link"
              disabled={busy}
              onClick={() => {
                clearBatch();
                setForm(startDraft(user, kind, initial));
                warn("");
              }}
            >
              {msg("放弃重试")}
            </Button>
          </div>
        )}
        {(corporations.length > 1 || (!allowed && corporations.length > 0)) && (
          <Choice
            label={msg("军团")}
            value={corp}
            disabled={locked}
            options={corporations.map((c) => ({ value: c.id, label: c.name }))}
            change={(value) => {
              setForm({
                ...startDraft(user, kind, new URLSearchParams()),
                corp: value,
              });
              setAttempted(false);
              warn("");
            }}
          />
        )}
        {loading ? (
          <p role="status">{msg("正在读取")}</p>
        ) : unavailable ? (
          !failed && <p role="alert">{msg("请先绑定本军团角色")}</p>
        ) : (
          <>
            {(growth || activity) && projects.length > 0 && (
              <Choice
                label={msg("福利项目")}
                value={project}
                change={resetProject}
                disabled={locked}
                options={projects.map((p) => ({
                  value: p.kind,
                  label: api.projectLabel(p.kind, p.config),
                }))}
              />
            )}
            {!available && (
              <p role="alert">{msg("该项目尚未开放，请联系管理员。")}</p>
            )}
            {existing && (
              <div className="ac-conflict" role="status">
                <span>
                  {msg("已有申请")} #{existing}
                </span>
                <Button
                  type="button"
                  disabled={busy}
                  variant="link"
                  onClick={() => showExisting(existing)}
                >
                  {msg("查看原单")}
                </Button>
              </div>
            )}
            {available && (
              <>
                {(loss || growth) && (
                  <Choice
                    label={loss ? msg("损失角色") : msg("接收角色")}
                    value={pilot}
                    options={options}
                    change={changePilot}
                    disabled={busy}
                  />
                )}
                {invalidPilot && <p role="alert">{msg("没有可用角色")}</p>}
                {loss && actor && (
                  <>
                    <Choice
                      label={msg("选择损失")}
                      value={km?.id || ""}
                      disabled={busy || losses.isFetching || direct.isFetching}
                      placeholder={
                        losses.isLoading || direct.isLoading
                          ? msg("正在读取")
                          : !choices.length
                            ? msg("暂无可申请的损失")
                            : msg("请选择")
                      }
                      options={choices.map((l) => ({
                        value: l.id,
                        label:
                          (l.ship_name || "#" + l.ship_type_id) +
                          " · KM #" +
                          l.id +
                          " · " +
                          api.date(l.occurred_at),
                      }))}
                      change={(v) =>
                        change({
                          km: v,
                          proof: undefined,
                          contract: "",
                          event: undefined,
                        })
                      }
                    />
                    {losses.hasNextPage && (
                      <Button
                        type="button"
                        variant="link"
                        disabled={busy || losses.isFetching}
                        onClick={() => void losses.fetchNextPage()}
                      >
                        {msg("加载更多")}
                      </Button>
                    )}
                    {form.km &&
                      !km &&
                      (!validID(form.km) || direct.isSuccess) && (
                        <p role="alert">{msg("记录已不可用")}</p>
                      )}
                    {lossConflict && (
                      <p role="alert">{msg("当前损失不符合申请条件")}</p>
                    )}
                    {expired && (
                      <p role="alert">
                        {msg("已超过 {0} 天补损申请时限", days)}
                      </p>
                    )}
                    {km && (
                      <>
                        <dl className="ac-compose-facts" aria-live="polite">
                          <div>
                            <dt>{msg("击毁报告")}</dt>
                            <dd>#{km.id}</dd>
                          </div>
                          <div>
                            <dt>{msg("星系")}</dt>
                            <dd>
                              {km.solar_system_name || "#" + km.solar_system_id}
                            </dd>
                          </div>
                          {kind === "srp" && (
                            <div>
                              <dt>{msg("军团活动")}</dt>
                              <dd>
                                {event && event !== "0" ? "#" + event : "—"}
                              </dd>
                            </div>
                          )}
                          <div>
                            <dt>{msg("核损金额")}</dt>
                            <dd>{msg("待核价")}</dd>
                          </div>
                        </dl>
                        <div className="ac-compose-grid">
                          {kind === "solo" && (
                            <label>
                              {msg("活动 ID（选填）")}
                              <FormInput
                                value={event ?? ""}
                                disabled={busy}
                                inputMode="numeric"
                                maxLength={19}
                                onChange={(e) =>
                                  change({ event: e.target.value.trim() })
                                }
                                aria-invalid={invalidEvent}
                              />
                              {invalidEvent && (
                                <small role="alert">
                                  {msg("请输入有效的活动 ID")}
                                </small>
                              )}
                            </label>
                          )}
                          <label>
                            {msg("购舰合同 ID（选填）")}
                            <FormInput
                              inputMode="numeric"
                              maxLength={19}
                              value={form.contract}
                              disabled={busy}
                              onChange={(e) =>
                                change({ contract: e.target.value.trim() })
                              }
                              aria-invalid={invalidContract}
                            />
                            {invalidContract && (
                              <small role="alert">
                                {msg("请输入有效的合同 ID")}
                              </small>
                            )}
                          </label>
                        </div>
                        <label className="ac-compose-field">
                          <span>
                            {msg("损失凭证")}
                            {requiredMark}
                          </span>
                          <FormInput
                            id={id + "-proof"}
                            value={proof}
                            required
                            disabled={busy}
                            maxLength={3000}
                            onChange={(e) => change({ proof: e.target.value })}
                            aria-label={msg("损失凭证")}
                            aria-invalid={badProof}
                            aria-describedby={
                              badProof ? id + "-missing" : undefined
                            }
                          />
                          {badProof && (
                            <small role="alert" id={id + "-missing"}>
                              {msg("请填写损失凭证")}
                            </small>
                          )}
                        </label>
                      </>
                    )}
                  </>
                )}
                {growth && (
                  <dl className="ac-compose-facts">
                    <div>
                      <dt>{msg("技能要求")}</dt>
                      <dd>
                        <GrowthStatus
                          data={growthStatus.data}
                          failed={growthStatus.isError}
                        />
                      </dd>
                    </div>
                  </dl>
                )}
                {activity && (
                  <ActivityFields
                    characters={chars}
                    crew={crew}
                    locked={locked}
                    images={form.images}
                    limited={limited}
                    update={(ids, images) => {
                      const keep = !!owner && ids.includes(owner.id);
                      change({
                        crew: ids,
                        images,
                        contractOwner: keep ? owner.id : ids[0],
                        contract: keep ? form.contract : "",
                      });
                    }}
                  />
                )}
                {(activity || growth) && (
                  <RewardSummary compact rewards={policy?.config.rewards} />
                )}
                {(capital || (activity && owner && !retry)) && (
                  <ContractChoice
                    key={project + ":" + corp}
                    characters={capital ? chars : participants}
                    pilot={capital ? recipient : (owner?.id ?? "")}
                    choosePilot={
                      capital
                        ? changePilot
                        : (v) => change({ contractOwner: v, contract: "" })
                    }
                    busy={locked}
                    purchase={capital}
                    contract={form.contract}
                    select={(v) => change({ contract: v })}
                  />
                )}
                {retry && form.contract && (
                  <span>
                    {msg("合同材料（选填）")} #{form.contract}
                  </span>
                )}
                {capital && (
                  <>
                    {capitalStatus.isLoading && (
                      <p role="status">{msg("正在读取")}</p>
                    )}
                    {!existing && hint && <p role="alert">{hint}</p>}
                    {invalidContract && (
                      <p role="alert">{msg("请输入有效的合同 ID")}</p>
                    )}
                    {purchase && purchase.character_id !== recipient && (
                      <p role="alert">{capitalHint("contract_invalid")}</p>
                    )}
                    {purchase && (
                      <dl className="ac-compose-facts" aria-live="polite">
                        <div>
                          <dt>{msg("购舰角色")}</dt>
                          <dd>{purchase.character_name}</dd>
                        </div>
                        <div>
                          <dt>{msg("舰型")}</dt>
                          <dd>
                            {purchase.ship_name || "#" + purchase.ship_type_id}
                          </dd>
                        </div>
                        <div>
                          <dt>{msg("实付金额")}</dt>
                          <dd>{api.money(purchase.price_minor)} ISK</dd>
                        </div>
                        <div>
                          <dt>{msg("补贴金额")}</dt>
                          <dd>{api.money(purchase.award_minor)} ISK</dd>
                        </div>
                      </dl>
                    )}
                  </>
                )}
                <label className="ac-compose-field">
                  <span>
                    {msg("申请说明")}
                    {loss && requiredMark}
                  </span>
                  <FormTextArea
                    aria-label={msg("申请说明")}
                    id={id + "-note"}
                    value={form.note}
                    disabled={locked}
                    onChange={(e) => change({ note: e.target.value })}
                    rows={3}
                    required={loss}
                    maxLength={1000}
                    aria-invalid={badNote}
                    aria-describedby={badNote ? id + "-note-error" : undefined}
                    placeholder={loss ? msg("简述本次损失") : msg("选填")}
                  />
                  {badNote && (
                    <small role="alert" id={id + "-note-error"}>
                      {msg("请填写申请说明")}
                    </small>
                  )}
                </label>
              </>
            )}
          </>
        )}
        {failed && (
          <div role="alert" className="ac-welfare-search">
            <span>{failed.error?.message || msg("读取失败，请重试")}</span>
            <Button
              type="button"
              variant="link"
              disabled={busy}
              onClick={() => void failed.refetch()}
            >
              {msg("重试")}
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" ref={errorRef}>
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

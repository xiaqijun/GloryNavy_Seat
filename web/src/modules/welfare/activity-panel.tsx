import { FormChoice } from "@/components/ui/form-choice";
import { FormInput, FormTextArea } from "@/components/ui/form-fields";
import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronRight,
  FileText,
  Paperclip,
  Plus,
  Search,
  Settings2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { AccountCharacterSelect } from "@/components/account-character-select";
import { RewardSummary } from "@/components/reward-summary";
import { getCatalog } from "@/modules/exchange/catalog-api";
import {
  amount as contractAmount,
  getContracts,
  title as contractTitle,
} from "@/modules/eve/contracts-api";
import { APIError, apiFetch } from "@/lib/http";
import { msg } from "@/lib/i18n";
import * as api from "./api";
import "./activity-dialog.css";

export function ActivityPanel({
  corp,
  csrf,
  policies,
  characters,
  administrator,
  done,
  onRequest,
}: {
  onRequest?: (project: string) => void;
  corp: string;
  csrf: string;
  policies: api.Policy[];
  characters: api.Character[];
  administrator: boolean;
  done: () => void;
}) {
  const [editing, setEditing] = useState<api.Policy | "new" | null>(null);
  const [applying, setApplying] = useState<api.Policy | null>(null);
  const available = policies.filter(
    (p) =>
      p.kind.startsWith("activity_") && (p.config.enabled || administrator),
  );
  return (
    <section className="welfare-activity-section" aria-label={msg("活动项目")}>
      <div className="welfare-activity-heading">
        <h2>{msg("活动项目")}</h2>
        {administrator && (
          <Button variant="outline" onClick={() => setEditing("new")}>
            <Plus size={16} />
            {msg("新增项目")}
          </Button>
        )}
      </div>
      {available.length ? (
        <div className="welfare-activity-grid">
          {available.map((p) => (
            <Card key={p.kind} className="welfare-activity-card">
              <div className="welfare-activity-card-title">
                <strong>{p.config.project_name}</strong>
                {administrator && (
                  <Button
                    variant="outline"
                    aria-label={msg("编辑{0}", p.config.project_name)}
                    onClick={() => setEditing(p)}
                  >
                    <Settings2 size={16} />
                  </Button>
                )}
              </div>
              <RewardSummary rewards={p.config.rewards} compact />
              <Button
                disabled={!p.config.enabled || !characters.length}
                onClick={() => onRequest ? onRequest(p.kind) : setApplying(p)}
              >
                {msg("申请")}
              </Button>
            </Card>
          ))}
        </div>
      ) : (
        <Card>{msg("暂无活动项目")}</Card>
      )}
      {editing && (
        <ProjectEditor
          corp={corp}
          csrf={csrf}
          current={editing === "new" ? undefined : editing}
          close={() => setEditing(null)}
          done={() => {
            setEditing(null);
            done();
          }}
        />
      )}
      {applying && (
        <ApplicationEditor
          corp={corp}
          csrf={csrf}
          project={applying}
          characters={characters}
          close={() => setApplying(null)}
          done={() => {
            setApplying(null);
            done();
          }}
        />
      )}
    </section>
  );
}

function ProjectEditor({
  corp,
  csrf,
  current,
  close,
  done,
}: {
  corp: string;
  csrf: string;
  current?: api.Policy;
  close: () => void;
  done: () => void;
}) {
  const [name, setName] = useState(current?.config.project_name || "");
  const [rewardID, setRewardID] = useState(
    current?.config.reward_id === "0" ? "" : current?.config.reward_id || "",
  );
  const [coins, setCoins] = useState(
    String((current?.config.rewards?.coins_minor || 0) / 100),
  );
  const [claimLimit, setClaimLimit] = useState(
    current?.config.claim_limit === undefined
      ? "0"
      : String(current.config.claim_limit),
  );
  const [enabled, setEnabled] = useState(current?.config.enabled ?? true);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const catalog = useQuery({
    queryKey: ["catalog", "all"],
    queryFn: ({ signal }) => getCatalog(signal),
  });
  const choices = (catalog.data || []).filter(
    (r) =>
      (!r.archived || r.id === current?.config.reward_id) &&
      r.content.fittings.every((f) => f.corporation_id === corp),
  );
  const selected = choices.find((r) => r.id === rewardID);
  const rewardOptions = [
    { value: "", label: msg("仅果壳币") },
    ...choices.map((r) => ({ value: r.id, label: r.name })),
  ];
  if (rewardID && !selected)
    rewardOptions.push({
      value: rewardID,
      label: catalog.isPending
        ? msg("正在加载奖励")
        : msg("奖励 #{0} 不可用", rewardID),
    });
  const valid =
    !!name.trim() &&
    name.trim().length <= 100 &&
    (!rewardID || !!selected) &&
    /^\d+(\.\d{1,2})?$/.test(coins) &&
    (Number(coins) > 0 || !!selected) &&
    /^\d+$/.test(claimLimit) &&
    Number(claimLimit) <= 1000;
  const previewCoins = /^\d+(\.\d{1,2})?$/.test(coins) ? api.minor(coins) : 0;
  return (
    <Modal
      className="act-form-modal"
      title={current ? msg("项目配置") : msg("新增活动项目")}
      close={close}
      busy={busy}
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={busy}>
            {msg("取消")}
          </Button>
          <Button
            type="submit"
            form="activity-project-form"
            disabled={busy || !valid}
          >
            {busy ? msg("正在保存") : msg("保存")}
          </Button>
        </>
      }
    >
      <form
        id="activity-project-form"
        className="act-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || !valid) return;
          setBusy(true);
          setError("");
          try {
            await api.post("activity/projects", csrf, {
              corporation_id: corp,
              project_id: current?.kind.slice(9) || "0",
              version: current?.version || "0",
              request_key: crypto.randomUUID(),
              name: name.trim(),
              enabled,
              reward_id: selected?.id || "0",
              reward_version: selected?.version || "0",
              coins_minor: api.minor(coins),
              claim_limit: Number(claimLimit),
            });
            done();
          } catch (e) {
            setError(e instanceof Error ? e.message : msg("操作失败"));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="act-field">
          {msg("项目名称")}
          <FormInput
            autoFocus
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="act-field">
          <span>{msg("奖励库")}</span>
          <Select
            label={msg("奖励库")}
            value={rewardID}
            onValueChange={setRewardID}
            options={rewardOptions}
            disabled={catalog.isPending}
          />
        </div>
        <div className="act-pair">
          <label className="act-field">
            {msg("果壳币数量")}
            <FormInput
              type="number"
              min="0"
              step="0.01"
              value={coins}
              onChange={(e) => setCoins(e.target.value)}
            />
          </label>
          <label className="act-field">
            {msg("每个角色上限")}
            <FormInput
              type="number"
              min="0"
              max="1000"
              step="1"
              value={claimLimit}
              onChange={(e) => setClaimLimit(e.target.value)}
            />
            <small>{msg("填 0 表示不限制")}</small>
          </label>
        </div>
        <FormChoice
          className="act-open"
          type="switch"
          checked={enabled}
          onChange={(isChecked) => setEnabled(isChecked)}
        >
          {msg("开放申请")}
        </FormChoice>
        {(selected || previewCoins > 0) && (
          <section className="act-preview">
            <h3>{msg("发放内容")}</h3>
            <RewardSummary
              rewards={{
                ...(selected?.content ?? { items: [], fittings: [] }),
                coins_minor: previewCoins,
              }}
              compact
            />
          </section>
        )}
        {(error || catalog.isError) && (
          <p role="alert">{error || catalog.error?.message}</p>
        )}
      </form>
    </Modal>
  );
}

function validScreenshot(file: File) {
  return (
    file.size > 0 &&
    file.size <= 2 * 1024 * 1024 &&
    ["image/jpeg", "image/png", "image/webp"].includes(file.type)
  );
}
function ApplicationEditor({
  corp,
  csrf,
  project,
  characters,
  close,
  done,
}: {
  corp: string;
  csrf: string;
  project: api.Policy;
  characters: api.Character[];
  close: () => void;
  done: () => void;
}) {
  const [selectedCharacters, setSelectedCharacters] = useState<string[]>(
    characters[0] ? [characters[0].id] : [],
  );
  const [description, setDescription] = useState("");
  const [previews, setPreviews] = useState<{ file: File; url: string }[]>([]);
  const previewURLs = useRef(new Set<string>());
  const files = previews.map(({ file }) => file);
  const [contractCharacterID, setContractCharacterID] = useState(
    characters[0]?.id || "",
  );
  const [contractID, setContractID] = useState("");
  const [contractSearch, setContractSearch] = useState("");
  const [contractQuery, setContractQuery] = useState("");
  const [showContracts, setShowContracts] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [fileError, setFileError] = useState("");
  const recipients = characters.filter((c) =>
    selectedCharacters.includes(c.id),
  );
  const canSubmit =
    recipients.length > 0 &&
    files.length >= 1 &&
    files.length <= 3 &&
    files.every(validScreenshot) &&
    !fileError;
  const allSelected =
    characters.length > 0 && recipients.length === characters.length;
  const changeContractOwner = (id: string) => {
    setContractCharacterID(id);
    setContractID("");
    setContractSearch("");
    setContractQuery("");
  };
  const selectRecipients = (ids: string[]) => {
    setSelectedCharacters(ids);
    if (!ids.includes(contractCharacterID)) {
      changeContractOwner(ids[0] || "");
    }
  };
  const toggleCharacter = (id: string) =>
    selectRecipients(
      selectedCharacters.includes(id)
        ? selectedCharacters.filter((value) => value !== id)
        : [...selectedCharacters, id],
    );
  useEffect(() => {
    const urls = previewURLs.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);
  const contractCharacter = recipients.find(
    (character) => character.id === contractCharacterID,
  );
  const editingSearch = contractSearch.trim() !== contractQuery;
  const contractList = useInfiniteQuery({
    queryKey: [
      "activity",
      "contracts",
      contractCharacter?.account_id,
      contractCharacterID,
      contractQuery,
    ],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      getContracts(
        {
          kind: "character",
          id: contractCharacterID,
          name: contractCharacter?.name || "",
        },
        new URLSearchParams({ q: contractQuery, before: pageParam }),
        signal,
      ),
    getNextPageParam: (page) => page.next_cursor || undefined,
    enabled: showContracts && !!contractCharacter && !editingSearch,
    retry: false,
    gcTime: 0,
  });
  const contractItems =
    contractList.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Modal
      className="act-form-modal"
      title={
        project.config.project_name
          ? msg("申请 · {0}", project.config.project_name)
          : msg("活动福利申请")
      }
      close={close}
      busy={busy}
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={busy}>
            {msg("取消")}
          </Button>
          <Button
            type="submit"
            form="activity-application-form"
            disabled={busy || !canSubmit}
          >
            {busy
              ? msg("正在提交")
              : recipients.length > 1
                ? msg("提交 {0} 份申请", recipients.length)
                : msg("提交申请")}
          </Button>
        </>
      }
    >
      <form
        id="activity-application-form"
        className="act-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || !canSubmit) return;
          setBusy(true);
          setError("");
          try {
            const form = new FormData();
            form.set("corporation_id", corp);
            form.set("project_id", project.kind.slice(9));
            recipients.forEach(({ id }) => form.append("character_id", id));
            if (description.trim()) form.set("description", description.trim());
            if (contractID && contractCharacter)
              form.set("contract_id", contractID);
            form.set("request_key", crypto.randomUUID());
            files.forEach((file) => form.append("images", file));
            const response = await apiFetch(
              "/api/v1/welfare/activity/applications",
              {
                method: "POST",
                credentials: "same-origin",
                headers: { "X-CSRF-Token": csrf },
                body: form,
              },
            );
            const payload = await response.json().catch(() => null);
            if (!response.ok)
              throw new APIError(
                payload?.error?.message || msg("提交失败"),
                response.status,
                payload?.request_id,
              );
            done();
          } catch (e) {
            setError(e instanceof Error ? e.message : msg("操作失败"));
          } finally {
            setBusy(false);
          }
        }}
      >
        <RewardSummary rewards={project.config.rewards} compact />
        <div role="group" aria-labelledby="activity-recipients">
          <div className="act-line">
            <h3 id="activity-recipients">{msg("领取角色")}</h3>
            <span aria-live="polite">
              {msg("已选 {0} 个", recipients.length)}
            </span>
            <Button
              variant="link"
              type="button"
              onClick={() =>
                selectRecipients(allSelected ? [] : characters.map((c) => c.id))
              }
            >
              {allSelected ? msg("清空") : msg("全选")}
            </Button>
          </div>
          <div className="act-people">
            {characters.map((character) => (
              <FormChoice
                key={character.id}
                type="checkbox"
                checked={selectedCharacters.includes(character.id)}
                onChange={() => toggleCharacter(character.id)}
              >
                <span>{character.name}</span>
              </FormChoice>
            ))}
          </div>
          {!recipients.length && (
            <p role="alert">{msg("请至少选择一个领取角色")}</p>
          )}
        </div>
        <FormTextArea
          aria-label={msg("申请说明")}
          placeholder={msg("申请说明（选填）")}
          rows={2}
          maxLength={1000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        {!!recipients.length && (
          <div className="act-contract">
            <button
              type="button"
              className="act-contract-trigger"
              onClick={() => setShowContracts(!showContracts)}
              aria-expanded={showContracts}
            >
              <ChevronRight size={16} aria-hidden="true" />
              {msg("合同材料（选填）")}
              {!showContracts && contractID && <strong>#{contractID}</strong>}
            </button>
            {showContracts && (
              <div className="act-contract-body">
                {recipients.length > 1 && (
                  <AccountCharacterSelect
                    label={msg("合同所属角色")}
                    value={contractCharacterID}
                    onChange={changeContractOwner}
                    characters={recipients}
                  />
                )}
                <div className="act-search">
                  <FormInput
                    aria-label={msg("搜索合同")}
                    placeholder={msg("搜索合同描述或 ID")}
                    value={contractSearch}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        !event.nativeEvent.isComposing
                      ) {
                        event.preventDefault();
                        setContractQuery(contractSearch.trim());
                      }
                    }}
                    onChange={(event) => setContractSearch(event.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={msg("搜索合同")}
                    onClick={() => setContractQuery(contractSearch.trim())}
                  >
                    <Search size={16} />
                  </Button>
                </div>
                {contractID && (
                  <button
                    type="button"
                    className="act-chosen"
                    aria-label={msg("移除合同 #{0}", contractID)}
                    onClick={() => setContractID("")}
                  >
                    <FileText size={15} />
                    {msg("合同 #{0}", contractID)}
                    <X size={15} />
                  </button>
                )}
                {editingSearch ? null : contractList.isPending ? (
                  <small role="status">{msg("正在读取合同")}</small>
                ) : contractList.isError &&
                  !contractList.isFetchNextPageError ? (
                  <div className="act-line">
                    <span role="alert">{msg("合同读取失败，请重试")}</span>
                    <Button
                      variant="link"
                      type="button"
                      onClick={() => void contractList.refetch()}
                    >
                      {msg("重试")}
                    </Button>
                  </div>
                ) : (
                  <div className="act-options">
                    {contractItems.length ? (
                      contractItems.map((contract) => (
                        <button
                          type="button"
                          key={contract.id}
                          aria-pressed={contract.id === contractID}
                          onClick={() => setContractID(contract.id)}
                        >
                          <span>
                            {contractTitle(contract)}
                            <small>
                              #{contract.id} ·{" "}
                              {contractAmount(
                                contract.type === "courier"
                                  ? contract.reward
                                  : contract.price,
                              )}{" "}
                              ISK
                            </small>
                          </span>
                          {contract.id === contractID && <Check size={16} />}
                        </button>
                      ))
                    ) : (
                      <small>{msg("没有匹配的合同")}</small>
                    )}
                  </div>
                )}
                {!editingSearch &&
                  contractList.hasNextPage &&
                  (!contractList.isError ||
                    contractList.isFetchNextPageError) && (
                    <div className="act-line">
                      {contractList.isFetchNextPageError && (
                        <span role="alert">{msg("合同读取失败，请重试")}</span>
                      )}
                      <Button
                        type="button"
                        variant="link"
                        disabled={contractList.isFetching}
                        onClick={() =>
                          void contractList.fetchNextPage({
                            cancelRefetch: false,
                          })
                        }
                      >
                        {contractList.isFetchingNextPage
                          ? msg("正在读取合同")
                          : contractList.isFetchNextPageError
                            ? msg("重试")
                            : msg("加载更多")}
                      </Button>
                    </div>
                  )}
              </div>
            )}
          </div>
        )}
        <div className="act-files">
          <label className="act-upload">
            <Paperclip size={16} aria-hidden="true" />
            {msg("添加截图")} · {files.length} / 3
            <input
              aria-label={msg("选择截图")}
              aria-describedby="activity-file-help"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              onChange={(event) => {
                const incoming = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (!incoming.length) return;
                if (files.length + incoming.length > 3) {
                  setFileError(msg("最多添加 3 张截图，本次选择未添加"));
                  return;
                }
                if (!incoming.every(validScreenshot)) {
                  setFileError(msg("截图格式不支持、文件为空或超过 2 MB"));
                  return;
                }
                setFileError("");
                const added = incoming.map((file) => {
                  const url = URL.createObjectURL(file);
                  previewURLs.current.add(url);
                  return { file, url };
                });
                setPreviews([...previews, ...added]);
              }}
            />
          </label>
          <small id="activity-file-help">
            {msg("1–3 张 JPG、PNG 或 WebP，单张不超过 2 MB")}
          </small>
          {fileError && (
            <div role="alert" className="act-line">
              {fileError}
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label={msg("关闭")}
                onClick={() => setFileError("")}
              >
                <X size={16} />
              </Button>
            </div>
          )}
          {previews.length > 0 && (
            <div className="act-attached" aria-label={msg("截图预览")}>
              {previews.map(({ file, url }, index) => (
                <div key={url}>
                  <a href={url} target="_blank" rel="noreferrer">
                    <img src={url} alt={msg("活动截图 {0}", index + 1)} />
                    <span>{file.name}</span>
                  </a>
                  <Button
                    variant="ghost"
                    size="icon"
                    type="button"
                    aria-label={msg("移除截图 {0}", index + 1)}
                    onClick={() => {
                      URL.revokeObjectURL(url);
                      previewURLs.current.delete(url);
                      setPreviews(previews.filter((_, i) => i !== index));
                      setFileError("");
                    }}
                  >
                    <X size={16} />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
      </form>
    </Modal>
  );
}

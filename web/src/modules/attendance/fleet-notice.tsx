import { FormTextArea } from "@/components/ui/form-fields";
import { useId, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, APIError, getData } from "@/lib/http";
import { getLocale, msg } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast-context";
import { Modal } from "@/components/ui/dialog";
import { CalendarDays, ClipboardList, Flag, HeartPulse, MapPin, Navigation, Ship, Waypoints } from "lucide-react";
import { formatDate } from "./api";
import { FleetDispatch } from "./fleet-dispatch";
import { FleetMOTDStatus } from "./fleet-motd-status";
import { FleetChoice } from "./fleet-notice-choices";

type Links = { commander_id: string; fire_anchor: string; fire_anchor_id: string; logistics_anchor: string; logistics_anchor_id: string; fitting_dna: string };
type Notice = { solar_system: string; doctrine: string; meeting_point: string; commander: string; details: string; links: Links; revision: number; updated_at?: string };
const emptyLinks: Links = { commander_id: "", fire_anchor: "", fire_anchor_id: "", logistics_anchor: "", logistics_anchor_id: "", fitting_dna: "" };
const empty: Notice = { solar_system: "", doctrine: "", meeting_point: "", commander: "", details: "", links: emptyLinks, revision: 0 };
const isNotice = (v: unknown): v is Notice => {
  if (!v || typeof v !== "object") return false;
  const n = v as Record<string, unknown>;
  return ["solar_system", "doctrine", "meeting_point", "commander", "details"].every(k => typeof n[k] === "string") && !!n.links && typeof n.links === "object" && Object.keys(emptyLinks).every(k => typeof (n.links as Record<string, unknown>)[k] === "string") && Number.isSafeInteger(n.revision) && Number(n.revision) >= 0;
};
type Character = { id: string; name: string };
const isEnvelope = (v: unknown): v is {notice: Notice | null; characters: Character[]} => {
  if (!v || typeof v !== "object") return false;
  const data = v as { notice?: unknown; characters?: unknown };
  return (data.notice === null || isNotice(data.notice)) && Array.isArray(data.characters) && data.characters.every(c => c && typeof c === "object" && typeof c.id === "string" && /^[1-9]\d*$/.test(c.id) && typeof c.name === "string");
};

function NoticeBrief({ startsAt, notice }: { startsAt: string; notice?: Notice | null }) {
  const facts = [
    [CalendarDays, msg("集结时间（北京）"), formatDate(startsAt)],
    [MapPin, msg("集结星系"), notice?.solar_system],
    [Ship, msg("舰队建制"), notice?.doctrine],
    [Flag, msg("指挥"), notice?.commander],
    [Navigation, msg("火力走位"), notice?.links.fire_anchor],
    [HeartPulse, msg("后勤走位"), notice?.links.logistics_anchor],
    [Waypoints, msg("集结地点"), notice?.meeting_point],
  ] as const;
  return (
    <div className="co-brief">
      <dl>
        {facts.map(([Icon, label, text]) => text && (
          <div key={label}>
            <dt><Icon size={15} aria-hidden="true" />{label}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      {notice?.details && <div className="co-brief-note"><strong>{msg("公告内容")}</strong><p>{notice.details}</p></div>}
    </div>
  );
}

export function FleetNoticeEditor({eventID, corporationID, eventTitle, eventStartsAt, eventVersion, open, source, csrf, user, showSummary}: {eventID: string; corporationID:string; eventTitle:string; eventStartsAt:string; eventVersion:string; open:boolean; source:string; csrf: string; user: string; showSummary?: boolean}) {
  const client = useQueryClient();
  const toast = useToast();
  const formId = useId();
  const [visible, setVisible] = useState(false);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [edited, setEdited] = useState<Notice | null>(null);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const syncKey = useRef<{source:string;version:string;revision:number;key:string} | null>(null);
  const path = `/api/v1/attendance/events/${encodeURIComponent(eventID)}/fleet-notice`;
  const query = useQuery({queryKey:["attendance", "fleet-notice", user, eventID], queryFn:({signal}) => getData(path, isEnvelope, signal)});
  const draft = edited ?? query.data?.notice ?? empty;
  const save = useMutation({mutationFn: async () => {
    const response = await apiFetch(path, {method:"PUT", credentials:"same-origin", headers:{"Content-Type":"application/json", "X-CSRF-Token":csrf}, body:JSON.stringify({...draft, updated_at: undefined, request_key:key})});
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new APIError(payload?.error?.message ?? msg("保存失败，请重试"), response.status, payload?.request_id);
    if (!isNotice(payload?.data)) throw new APIError(msg("响应格式异常，请刷新核对结果"), response.status);
    return payload.data;
  }, onSuccess: notice => { client.setQueryData(["attendance", "fleet-notice", user, eventID], {notice, characters: query.data?.characters ?? []}); setEdited(null); setKey(crypto.randomUUID()); toast.success(msg("已保存")); }});
  const sync = useMutation({mutationFn: async () => {
    if(!syncKey.current || syncKey.current.source!==source || syncKey.current.version!==eventVersion || syncKey.current.revision!==draft.revision) syncKey.current={source,version:eventVersion,revision:draft.revision,key:crypto.randomUUID()};
    const response = await apiFetch(`/api/v1/attendance/events/${encodeURIComponent(eventID)}/fleet-motd`, {method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-CSRF-Token":csrf},body:JSON.stringify({source_character_id:source,version:eventVersion,revision:draft.revision,request_key:syncKey.current.key})});
    const payload=await response.json().catch(()=>null);
    if(!response.ok) throw new APIError(payload?.error?.message ?? msg("同步失败"),response.status,payload?.request_id);
    if(payload?.data?.queued!==true) throw new APIError(msg("响应格式异常，请刷新核对结果"),response.status);
  },onSuccess:()=>{syncKey.current=null;void client.invalidateQueries({queryKey:["attendance","fleet-motd",user,eventID]});}});
  const update = (field: keyof Notice, value: string) => { setEdited({...draft, [field]:value}); setKey(crypto.randomUUID()); save.reset(); };
  const updateLinked = (field: "commander" | "fire_anchor" | "logistics_anchor" | "doctrine", value: string, meta?: {id?: string; dna?: string}) => {
    const links = {...draft.links};
    if (field === "commander") links.commander_id = meta?.id ?? "";
    if (field === "fire_anchor") { links.fire_anchor = value; links.fire_anchor_id = meta?.id ?? ""; }
    if (field === "logistics_anchor") { links.logistics_anchor = value; links.logistics_anchor_id = meta?.id ?? ""; }
    if (field === "doctrine") links.fitting_dna = meta?.dna ?? "";
    setEdited({...draft, ...(field === "commander" || field === "doctrine" ? {[field]: value} : {}), links});
    setKey(crypto.randomUUID()); save.reset();
  };
  const submit = (event: FormEvent) => { event.preventDefault(); save.mutate(); };
  const busy = save.isPending || sync.isPending || dispatchBusy;
  return <>
    <div className="attendance-toolbar"><Button variant="outline" onClick={() => setVisible(true)}><ClipboardList />{msg("舰队公告")}</Button></div>
    {showSummary && <NoticeBrief startsAt={eventStartsAt} notice={query.isSuccess ? query.data.notice : null} />}
    {visible && <Modal title={msg("舰队公告")} className={showSummary ? "fleet-notice-modal co-notice-dialog" : "fleet-notice-modal"} close={() => setVisible(false)} busy={busy} onEscapeKeyDown={event => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused.closest(".fleet-notice-modal") && focused.getAttribute("role") === "combobox" && focused.getAttribute("aria-expanded") === "true") event.preventDefault();
    }} footer={<>
      <Button variant="outline" onClick={() => setVisible(false)} disabled={busy}>{msg("关闭")}</Button>
      {!query.isPending && !query.isError && <Button type="submit" form={formId} disabled={busy}>{save.isPending ? msg("正在保存") : msg("保存公告")}</Button>}
    </>}>
    {query.isPending ? <p role="status">{msg("正在读取")}</p> : query.isError ? <p role="alert">{query.error.message}</p> : <>
    <form id={formId} className="attendance-form fleet-notice-form" onSubmit={submit}>
    <fieldset className="fleet-notice-fields" disabled={busy}>
    <FleetChoice label={msg("星系")} kind="system" corporationID={corporationID} user={user} value={draft.solar_system} maxLength={120} required onChange={value=>update("solar_system", value)} />
    <FleetChoice label={msg("建制")} kind="doctrine" corporationID={corporationID} user={user} value={draft.doctrine} linked={draft.links.fitting_dna} maxLength={500} required onChange={(value,meta)=>updateLinked("doctrine", value, meta)} />
    <FleetChoice label={msg("集结地点")} kind="system" corporationID={corporationID} user={user} value={draft.meeting_point} maxLength={300} onChange={value=>update("meeting_point", value)} />
    <FleetChoice label={msg("指挥")} kind="character" corporationID={corporationID} user={user} value={draft.commander} linked={draft.links.commander_id} maxLength={120} characters={query.data?.characters} onChange={(value,meta)=>updateLinked("commander", value, meta)} />
    <FleetChoice label={msg("火力走位")} kind="character" corporationID={corporationID} user={user} value={draft.links.fire_anchor} linked={draft.links.fire_anchor_id} maxLength={120} characters={query.data?.characters} onChange={(value,meta)=>updateLinked("fire_anchor", value, meta)} />
    <FleetChoice label={msg("后勤走位")} kind="character" corporationID={corporationID} user={user} value={draft.links.logistics_anchor} linked={draft.links.logistics_anchor_id} maxLength={120} characters={query.data?.characters} onChange={(value,meta)=>updateLinked("logistics_anchor", value, meta)} />
    <label>{msg("补充信息")}<FormTextArea value={draft.details} maxLength={3000} onChange={e=>update("details", e.target.value)} /></label>
    </fieldset>
    <section className="fleet-notice-preview" aria-label={msg("公告预览")}>
      <strong>{msg("公告预览")}</strong>
      <div className="fleet-notice-preview-title">{eventTitle}</div>
      <dl>
        <div><dt>{msg("时间")}</dt><dd>{new Intl.DateTimeFormat(getLocale(),{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(eventStartsAt))}</dd></div>
        <div><dt>{msg("星系")}</dt><dd>{draft.solar_system || "—"}</dd></div>
        <div><dt>{msg("建制")}</dt><dd>{draft.doctrine || "—"}</dd></div>
        {draft.meeting_point && <div><dt>{msg("集结地点")}</dt><dd>{draft.meeting_point}</dd></div>}
        {draft.commander && <div><dt>{msg("指挥")}</dt><dd>{draft.commander}</dd></div>}
        {draft.links.fire_anchor && <div><dt>{msg("火力走位")}</dt><dd>{draft.links.fire_anchor}</dd></div>}
        {draft.links.logistics_anchor && <div><dt>{msg("后勤走位")}</dt><dd>{draft.links.logistics_anchor}</dd></div>}
      </dl>
      {draft.details && <div className="fleet-notice-details">{draft.details}</div>}
    </section>
    {save.isError && <p className="fleet-notice-save-status" role="alert">{save.error.message}</p>}
    </form><div className="fleet-notice-actions"><div className="attendance-toolbar fleet-notice-sync"><Button variant="outline" disabled={!open || !source || edited!==null || !query.data?.notice || busy} onClick={()=>sync.mutate()}>{sync.isPending ? msg("正在同步") : msg("同步舰队置顶")}</Button>{sync.isError && <span role="alert">{sync.error.message}</span>}</div><FleetMOTDStatus eventID={eventID} source={source} csrf={csrf} user={user} /><FleetDispatch eventID={eventID} user={user} csrf={csrf} revision={draft.revision} ready={edited===null && !!query.data?.notice && !busy} onBusyChange={setDispatchBusy} /></div>
    </>}
    </Modal>}
  </>;
}

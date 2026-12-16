import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, UsersRound, ChevronRight, Ship } from "lucide-react";
import { IconAction } from "@/components/ui/icon-action";
import { EveImage } from "@/components/eve-image";
import { msg } from "@/lib/i18n";
import type { Session } from "@/modules/identity/api";
import {
  getEvents,
  formatDate,
  type Event,
  type Entry,
  type Context,
} from "@/modules/attendance/api";
import { Workspace, CreateForm, EventDetail } from "@/modules/attendance/page";
import { BattlePanel } from "@/modules/attendance/battle-panel";
import { StarLocation } from "@/modules/attendance/location";
import { Button, Select, Modal, SearchBox, Status, StateBlock } from "../../ui";
import { Failure, Loading, Refresh } from "../shared";
import { Paging } from "../operations/common";
import { useBusinessParams } from "../operations/params";
import { contains } from "../operations/records";
import { useMinute, useCompact } from "./hooks";
import { Split } from "./split";
import { eventPage, eventStage, fleetMix } from "./data";
import "./corporation.css";
const labels = {
  active: msg("进行中"),
  upcoming: msg("待集结"),
  closed: msg("已结束"),
};

export default function Attendance({
  session,
  admin,
  checking,
}: {
  session: Session;
  admin: boolean;
  checking: boolean;
}) {
  const { params, patch } = useBusinessParams();
  if (params.get("view") === "online" && params.get("member") && !admin)
    return checking ? (
      <Loading />
    ) : (
      <StateBlock
        state="denied"
        title={msg("当前身份无权查看该页面")}
        action={msg("我的角色")}
        onAction={() => patch({ member: "" }, true)}
      />
    );
  return (
    <div className="co-root co-events">
      <Workspace
        user={session.user_id}
        csrf={session.csrf_token}
        renderEvents={(context) => (
          <EventBrowser session={session} context={context} />
        )}
      />
    </div>
  );
}

function EventBrowser({
  session,
  context,
}: {
  session: Session;
  context: Context;
}) {
  const { params, patch } = useBusinessParams();
  const user = session.user_id,
    csrf = session.csrf_token;
  const client = useQueryClient();
  const compact = useCompact();
  const now = useMinute();
  const [create, show] = useState(false);
  const [pages, turn] = useState([""]);
  const before = pages.at(-1) ?? "";
  const requested = params.get("event") || "";
  const [search, filter] = useState("");
  const [stage, change] = useState("");
  const q = useQuery({
    queryKey: ["attendance", "events", user, before],
    queryFn: ({ signal }) => getEvents(before, signal),
    refetchInterval: 30000,
  });
  const rows = eventPage(q.isSuccess ? q.data.events : [], stage, search, now);
  const current = requested || (!compact ? rows[0]?.id : "");
  const next = q.isSuccess ? q.data.next_cursor : "";
  const main = session.main_character?.id || session.character.id;
  const sourceContext = {
    ...context,
    characters: [...context.characters].sort(
      (a, b) => Number(b.id === main) - Number(a.id === main),
    ),
  };
  const close = () => {
    if (requested) patch({ event: "" }, true);
  };
  const reset = () => {
    filter("");
    change("");
    turn([""]);
    close();
  };
  const select = (id: string) => patch({ event: id, view: "events" });
  const list = (
    <div className="mn-card co-activities">
      <div className="co-filter">
        <Select
          label={msg("活动状态")}
          value={stage}
          options={[
            { value: "", label: msg("全部状态") },
            ...Object.entries(labels).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
          onValueChange={(v) => {
            change(v);
            close();
          }}
        />
        {context.corporations.length > 0 && (
          <Button
            onClick={() => show(true)}
            disabled={!sourceContext.characters.length}
          >
            <Plus size={16} />
            {msg("创建活动")}
          </Button>
        )}
      </div>
      <div className="co-filter">
        <SearchBox
          value={search}
          onChange={(v) => {
            filter(v);
            close();
          }}
          label={msg("本页活动名称或编号")}
        />
        <Refresh
          pending={q.isFetching}
          onClick={() => {
            void q.refetch();
            if (current)
              void client.invalidateQueries({
                queryKey: ["attendance", "event", user, current],
              });
          }}
        />
      </div>
      <div
        className="co-list-scroll"
        aria-label={msg("活动记录")}
        role="region"
      >
        {q.isError ? (
          <Failure error={q.error} retry={q.refetch} />
        ) : q.isPending ? (
          <Loading />
        ) : !rows.length ? (
          <StateBlock
            state="empty"
            title={
              search || stage ? msg("本页暂无匹配记录") : msg("暂无活动记录")
            }
            action={stage || search || before ? msg("重置筛选") : undefined}
            onAction={reset}
          />
        ) : (
          rows.map((e) => {
            const status = eventStage(e, now);
            return (
              <button
                key={e.id}
                className="co-activity"
                aria-pressed={current === e.id}
                onClick={() => select(e.id)}
              >
                <b>{e.title}</b>
                <Status
                  tone={
                    status === "active"
                      ? "mint"
                      : status === "upcoming"
                        ? "gold"
                        : "plain"
                  }
                >
                  {labels[status]}
                </Status>
                <small>
                  <time dateTime={e.starts_at}>{formatDate(e.starts_at)}</time>{" "}
                  · #{e.id}
                </small>
                <small>
                  <UsersRound size={14} />
                  {e.participants}
                  <ChevronRight size={14} />
                </small>
              </button>
            );
          })
        )}
      </div>
      <Paging
        older={
          next && !pages.includes(next)
            ? () => {
                turn([...pages, next]);
                close();
              }
            : undefined
        }
        newer={
          pages.length > 1
            ? () => {
                turn(pages.slice(0, -1));
                close();
              }
            : undefined
        }
      />
    </div>
  );
  return (
    <>
      <Split
        kind="events"
        selected={!!requested}
        list={list}
        details={
          !current ? null : !/^\d{1,20}$/.test(current) ||
            current.startsWith("0") ? (
            <StateBlock
              state="empty"
              title={msg("记录已不可用")}
              action={msg("返回活动记录")}
              onAction={reset}
            />
          ) : (
            <EventDetail
              user={user}
              csrf={csrf}
              id={current}
              key={current}
              context={sourceContext}
              back={close}
              focusHeading={compact}
              renderRoster={(event, entries, edit) => (
                <Roster
                  event={event}
                  entries={entries}
                  edit={edit}
                  user={user}
                  csrf={csrf}
                />
              )}
            />
          )
        }
      />
      {create && context.corporations.length > 0 && (
        <Modal
          title={msg("创建活动")}
          className="attendance-dialog"
          size="compact"
          close={() => show(false)}
        >
          <CreateForm
            csrf={csrf}
            context={sourceContext}
            done={(id) => {
              show(false);
              filter("");
              change("");
              turn([""]);
              void client.invalidateQueries({
                queryKey: ["attendance", "events", user],
              });
              select(id);
            }}
          />
        </Modal>
      )}
    </>
  );
}

function Roster({
  user,
  csrf,
  event,
  entries,
  edit,
}: {
  user: string;
  csrf: string;
  event: Event;
  entries: Entry[];
  edit: (e: Entry) => void;
}) {
  const [search, filter] = useState("");
  const rows = entries.filter((r) =>
    contains(search, r.name, r.ship_name, r.solar_system_name, r.character_id),
  );
  const ships = fleetMix(entries);
  return (
    <div className="co-roster" data-mix={!!ships.length}>
      <section className="mn-card co-crew">
        <header>
          <h2>
            {msg("出勤名单")} · {rows.length}
          </h2>
          <SearchBox
            label={msg("搜索角色、舰船或星系")}
            value={search}
            onChange={filter}
          />
        </header>
        {!rows.length ? (
          <StateBlock
            state="empty"
            title={search ? msg("暂无符合条件的记录") : msg("尚未点名")}
            action={search ? msg("重置筛选") : undefined}
            onAction={() => filter("")}
          />
        ) : (
          <div className="co-crew-table">
            <div className="co-crew-line co-crew-head">
              <span>{msg("角色")}</span>
              <span>{msg("舰船")}</span>
              <span>{msg("星系")}</span>
              <span>{msg("军团 PAP")}</span>
              <span>{msg("详情")}</span>
            </div>
            {rows.map((row) => (
              <div key={row.character_id} className="co-crew-line">
                <div className="co-unit">
                  <EveImage kind="character" id={row.character_id} />
                  <span>
                    <b>{row.name || "#" + row.character_id}</b>
                    <small>
                      {row.source === "manual"
                        ? msg("人工记录")
                        : msg("舰队点名")}
                      {!row.account_id ? msg(" · 历史未绑定记录") : ""}
                    </small>
                  </span>
                </div>
                <div className="co-unit">
                  {row.ship_type_id && row.ship_type_id !== "0" && (
                    <EveImage kind="type" id={row.ship_type_id} />
                  )}
                  <span>
                    {row.ship_name ||
                      (row.ship_type_id && row.ship_type_id !== "0"
                        ? "#" + row.ship_type_id
                        : "—")}
                    {!!row.losses && (
                      <small>{msg("损失 {0}", row.losses)}</small>
                    )}
                  </span>
                </div>
                <div>
                  {row.solar_system_id || row.solar_system_name ? (
                    <StarLocation
                      id={row.solar_system_id}
                      name={row.solar_system_name}
                      at={row.location_observed_at}
                    />
                  ) : (
                    "—"
                  )}
                </div>
                <div className="co-points">
                  <Status
                    tone={
                      !row.present ? "plain" : row.pap_points ? "mint" : "gold"
                    }
                  >
                    {!row.present
                      ? msg("已取消")
                      : row.pap_points
                        ? msg("{0} 分", row.pap_points)
                        : row.account_id
                          ? msg("未发放")
                          : msg("未绑定")}
                  </Status>
                  {event.state === "closed" && event.can_manage && (
                    <IconAction
                      label={msg("修订 {0}", row.name)}
                      onClick={() => edit(row)}
                    >
                      <Pencil size={16} />
                    </IconAction>
                  )}
                </div>
                <BattlePanel
                  user={user}
                  csrf={csrf}
                  entry={row}
                  event={event}
                />
              </div>
            ))}
          </div>
        )}
      </section>
      {!!ships.length && (
        <aside className="mn-card co-mix">
          <h2>
            <Ship size={17} />
            {msg("舰船构成")}
          </h2>
          {ships.map((s) => (
            <div key={s.id} className="co-unit">
              <EveImage kind="type" id={s.id} />
              <span>{s.name}</span>
              <b>× {s.count}</b>
            </div>
          ))}
        </aside>
      )}
    </div>
  );
}

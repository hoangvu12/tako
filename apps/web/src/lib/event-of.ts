import type { IconName } from "@/components/atoms/icons/Icon";
import type { TileArt } from "@/components/atoms/icons/ServiceIcon";
import type { Message } from "@/state/store";
import type { BotRef, WireEvent, WireMessageToBot, WireOpenedThread } from "../../../../packages/shared/bot-work";
import { PERSON_STOPPED_TURN_NAME } from "../../../../packages/shared/client-cancel";
import { failedTurnCause } from "../../../../packages/shared/failed-turn";
import { statusActivity } from "./activity-runs";
import { formatTime, shortDuration } from "./format-time";
import { activeLocale, t } from "./i18n";
import type { LocaleKey } from "@/locales";
import { peerLine, peerRequest, threadMail, type MailPlace } from "./peer-message";

export type LineIcon =
  | { kind: "bot"; botId?: string; name: string }
  | { kind: "app"; art: TileArt }
  | { kind: "apps"; art: TileArt[] }
  | { kind: "glyph"; name: IconName | "subagent" };

export type LineOpens =
  | { kind: "thread"; botId: string; threadId: string; name: string }
  | { kind: "bot"; botId: string }
  | { kind: "settings"; botId: string }
  | { kind: "job"; job: { id: string; name: string } }
  | { kind: "text"; text: string }
  | { kind: "message" };

export type LineGroup = "opened-running" | "opened-finished" | "messages" | "compacted";

export type NamedBot = Omit<BotRef, "botId"> & Partial<Pick<BotRef, "botId">>;
export type LinePart = string | { bots?: readonly NamedBot[]; words: string };

export interface EventLine {
  icon: LineIcon | null;
  words: string;
  parts?: readonly LinePart[];
  ring: boolean;
  arrow: boolean;
  tone: "quiet" | "failed";
  opens?: LineOpens;
  pickModel?: true;
  signIn?: true;
  group?: { kind: LineGroup; bot?: BotRef };
}

const SUBAGENT: LineIcon = { kind: "glyph", name: "subagent" };
const glyph = (name: IconName): LineIcon => ({ kind: "glyph", name });
const faceOf = (bot: NamedBot): LineIcon => ({ kind: "bot", botId: bot.botId, name: bot.name });

function line(icon: LineIcon | null, words: string, more: Partial<Omit<EventLine, "icon" | "words">> = {}): EventLine {
  return { icon, words, tone: "quiet", ...more, ring: more.ring ?? false, arrow: more.arrow ?? Boolean(more.opens) };
}

export const listOf = (names: readonly string[]): string =>
  new Intl.ListFormat(activeLocale(), { style: "long", type: "conjunction" }).format(names);

type MoreOfLine = Omit<Partial<EventLine>, "words" | "parts">;
const PLACE = "\uFFFC";

function saying(key: LocaleKey, said: readonly LinePart[], { icon = null, ...more }: MoreOfLine = {}, others: Record<string, string> = {}): EventLine {
  const [before = "", after = ""] = t(key, { ...others, name: PLACE, names: PLACE, bots: PLACE }).split(PLACE);
  const parts = [before, ...said, after].filter((part) => part !== "");
  return { ...line(icon, parts.map((part) => typeof part === "string" ? part : part.words).join(""), more), parts };
}

export function namingBots(key: LocaleKey, bots: readonly NamedBot[], more?: MoreOfLine, others?: Record<string, string>): EventLine {
  const unnamed = [...bots];
  const said = new Intl.ListFormat(activeLocale(), { style: "long", type: "conjunction" }).formatToParts(bots.map((bot) => bot.name))
    .map(({ type, value }): LinePart => type === "element" ? { bots: [unnamed.shift()!], words: value } : value);
  return saying(key, said, more, others);
}

const withBot = ({ botId, name }: NamedBot): Pick<EventLine, "group"> => botId ? { group: { kind: "messages", bot: { botId, name } } } : {};

const fromBot = (bot: NamedBot): EventLine => namingBots("chat.line.from", [bot], { icon: faceOf(bot), opens: { kind: "message" }, ...withBot(bot) });

function toBotLine({ to, state }: WireMessageToBot): EventLine {
  const more = { icon: faceOf(to), opens: { kind: "message" as const } };
  switch (state) {
    case "waiting":
    case "working": return namingBots("chat.line.messaged", [to], { ...more, ...withBot(to), ring: true });
    case "answered":
    case "ended": return namingBots("chat.line.messaged", [to], { ...more, ...withBot(to) });
    case "stopped": return namingBots("chat.line.stopped", [to], more);
    case "not-delivered": return namingBots("chat.line.notDelivered", [to], { ...more, tone: "failed" });
  }
}

function openedLine(opened: WireOpenedThread): EventLine {
  const { title, botId, threadId, device, state, stoppedBy } = opened;
  const more = { icon: SUBAGENT, opens: { kind: "thread" as const, botId, threadId, name: title } };
  const named = (key: LocaleKey, extra: MoreOfLine = {}) => saying(key, [{ words: title }], { ...more, ...extra }, device ? { device } : {});
  switch (state) {
    case "running": return named(device ? "chat.line.openedOn" : "chat.line.opened", { ring: true, ...(device ? {} : { group: { kind: "opened-running" } }) });
    case "finished": return named("chat.line.finished", { group: { kind: "opened-finished" } });
    case "failed": return named("chat.line.failed", { tone: "failed" });
    case "stopped": return named(stoppedBy?.kind === "bot" ? "chat.line.stopped" : "chat.line.youStopped");
  }
}

const WAITING = { computer: "chat.line.computerWaiting", browser: "chat.line.browserWaiting" } as const;
const WAITED = { computer: "chat.line.computerWaited", browser: "chat.line.browserWaited" } as const;
const WAIT_STOPPED = { computer: "chat.line.computerStopped", browser: "chat.line.browserStopped" } as const;
const APP = { added: "chat.line.appAdded", updated: "chat.line.appUpdated", removed: "chat.line.appRemoved" } as const;
const KNOWN_JOB = { learned: "chat.line.jobLearned", used: "chat.line.jobUsed" } as const;
const ROUTINE = { paused: "chat.line.routinePaused", stopped: "chat.line.routineStopped", done: "chat.line.routineDone", "could-not-check": "chat.line.routineCouldntCheck" } as const;

const COMPUTER = {
  offline: "chat.line.deviceOff", lost: "chat.line.deviceLost", locked: "chat.line.deviceLocked", stopped: "chat.line.deviceStopped",
  interrupted: "chat.line.deviceInterrupted", failed: "chat.line.deviceFailed",
  "no-app": "chat.line.deviceNoApp", "older-version": "chat.line.deviceOlder", unsupported: "chat.line.deviceUnsupported",
} as const;

export function appLine(event: WireEvent): EventLine | null {
  const why = "why" in event && event.why ? { opens: { kind: "text" as const, text: event.why } } : {};
  switch (event.kind) {
    case "wait": {
      const icon = glyph("hourglass");
      if (event.state === "waiting") return line(icon, t(WAITING[event.for]), { ...why, ring: true });
      return line(icon, event.state === "done" ? t(WAITED[event.for], { time: shortDuration(event.ms ?? 0) }) : t(WAIT_STOPPED[event.for]), why);
    }
    case "ai": {
      const icon = glyph("chip"), name = event.name ?? "";
      switch (event.state) {
        case "switched":
          return line(icon, event.until ? t("chat.line.switchedUntil", { name, time: formatTime(event.until) }) : t("chat.line.switchedTo", { name }),
            { ...why, ...(event.pickModel ? { pickModel: true as const } : {}) });
        case "answered-instead": return line(icon, t("chat.line.answeredInstead", { name }), why);
        case "still-limited": return line(icon, t("chat.line.stillLimited", { name }), { ...why, tone: "failed" });
        case "cannot-continue": return line(icon, t("chat.line.cannotContinue"), { ...why, tone: "failed" });
        case "retrying": return line(icon, t("chat.line.retrying"), { ...why, ring: true });
        case "reconnected": return line(icon, t("chat.line.reconnected"), why);
      }
    }
    case "batch": return line(glyph("pause"), t("chat.line.batchPaused", { done: event.done, total: event.total }), { ...why, ring: true });
    case "app": return line(glyph("plug"), t(APP[event.state], { name: event.name }), why);
    case "project": return line(glyph("folder-plus"), t("chat.line.projectAdded", { name: event.name }));
    case "moved": return line(glyph("display"), event.state === "moved" ? t("chat.line.movedTo", { name: event.name }) : t("chat.line.notMovedTo", { name: event.name, why: event.why ?? "" }), why);
    case "routine":
      if (!(event.state in ROUTINE)) return null;
      return line(glyph("clock"), t(ROUTINE[event.state], { name: event.name }), why);
    case "computer": return line(glyph("display"), t(COMPUTER[event.state], { name: event.name }), why);
    case "known-job": return line(glyph("list-checks"), t(KNOWN_JOB[event.state], { name: event.name }), { opens: { kind: "job", job: { id: event.job, name: event.name } } });
    case "same-name": return line(glyph("person"), t("chat.line.sameName", { name: event.name }), why);
    case "answered-for-you": return namingBots("chat.line.answeredForYou", [event.peer], { icon: faceOf(event.peer) });
  }
}

export const isOwnSubagent = ({ threadRef }: Pick<Message, "threadRef">, botId: string): boolean => Boolean(threadRef && (threadRef.subagent || threadRef.botId === botId));

function threadLine(message: Message, botId: string): EventLine | null {
  const ref = message.threadRef, tool = message.tool;
  if (!ref || !tool) return null;
  const more = { opens: { kind: "thread" as const, botId: ref.botId, threadId: ref.threadId, name: ref.title }, tone: tool.ok === false ? "failed" as const : "quiet" as const };
  if (isOwnSubagent(message, botId)) return saying("chat.line.opened", [{ words: ref.title }], { icon: SUBAGENT, opens: more.opens });
  const from = message.roomRequest?.phase === "result" ? message.from : undefined;
  if (from?.name) return namingBots(tool.ok === false ? "chat.line.failed" : "chat.line.from", [{ botId: from.botId, name: from.name }], { icon: faceOf({ botId: from.botId, name: from.name }), ...more });
  const to = message.handoff?.to;
  if (to && tool.ok !== false) return namingBots("chat.line.messaged", [to], { icon: faceOf(to), ...more });
  return line(message.handoff || message.roomRequest ? faceOf({ botId: ref.botId, name: ref.title }) : SUBAGENT, tool.name, more);
}

function statusLine(message: Message): EventLine | null {
  const status = statusActivity(message);
  if (!status) return null;
  if (status.kind === "stopped") return message.tool?.name === PERSON_STOPPED_TURN_NAME ? line(null, t("chat.line.youStoppedThis")) : null;
  const tool = message.tool;
  return line(null, status.text, {
    opens: { kind: "text", text: status.text },
    ...(tool?.pickModel ? { pickModel: true as const } : {}),
    ...(tool?.signIn ? { signIn: true as const } : {}),
  });
}

function mailLine(message: Message, place: MailPlace): EventLine | null {
  const mail = threadMail(message, place);
  if (!mail) return null;
  const opens: LineOpens = { kind: "message" };
  if (mail.kind === "result") return saying(mail.ok ? "chat.line.finished" : "chat.line.failed", [{ words: mail.title }], { icon: SUBAGENT, opens, tone: mail.ok ? "quiet" : "failed" });
  const sender = { botId: mail.botId, name: mail.name ?? "" };
  return namingBots(mail.kind === "brief" ? "chat.line.openedBy" : "chat.line.from", [sender], { icon: faceOf(sender), opens });
}

export interface LinePlace extends MailPlace {
  botId: string;
}

export function eventOf(message: Message, place: LinePlace): EventLine | null {
  if (message.forModel) return null;
  if (message.toBot) return toBotLine(message.toBot);
  if (message.opened) return openedLine(message.opened);
  if (message.event) return appLine(message.event);
  if (message.kind === "compacted" && message.compacted) {
    const { state, summary } = message.compacted;
    const words = state === "running" ? t("chat.line.compacting") : state === "done" ? t("chat.line.compacted") : t("chat.compacted.stopped");
    return line(glyph("layers"), words, {
      ring: state === "running",
      ...(summary?.trim() ? { opens: { kind: "message" as const } } : {}),
      ...(state === "done" ? { group: { kind: "compacted" as const } } : {}),
    });
  }
  if (message.kind === "activity") {
    if (message.threadRef) return threadLine(message, place.botId);
    const tool = message.tool;
    if (tool?.partial && !tool.owned && failedTurnCause(tool.name) !== null) {
      return line(glyph("exclamation-circle"), t("chat.line.partlyDone"), { opens: { kind: "text", text: failedTurnCause(tool.name) ?? tool.name } });
    }
    return statusLine(message);
  }
  if (message.kind === "text") {
    const asked = peerRequest(message, place.botId);
    if (asked) return fromBot(asked);
  }
  if (message.role === "user" && message.kind === "text") {
    const mail = mailLine(message, place);
    if (mail) return mail;
    const peer = peerLine(message);
    if (peer && peer.botId !== place.botId && !message.sender) {
      return fromBot(peer);
    }
  }
  return null;
}

export interface LineRun<Row> { rows: Row[]; line: EventLine }

export function linesInARow<Row>(rows: readonly Row[], lineOf: (row: Row) => EventLine | null | "skip"): Map<Row, LineRun<Row> | "joined"> {
  const runs = new Map<Row, LineRun<Row> | "joined">();
  let open: { rows: Row[]; lines: EventLine[] } | null = null;
  const close = () => {
    if (open && open.rows.length > 1) {
      runs.set(open.rows[0]!, { rows: open.rows, line: runLine(open.lines) });
      for (const row of open.rows.slice(1)) runs.set(row, "joined");
    }
    open = null;
  };
  for (const row of rows) {
    const one = lineOf(row);
    if (one === "skip") continue;
    const group = one?.group;
    const newest = open?.lines[0]!.group;
    const joins = group && newest?.kind === group.kind && newest.bot?.botId === group.bot?.botId;
    if (!joins) close();
    if (!group) continue;
    open ??= { rows: [], lines: [] };
    open.rows.push(row);
    open.lines.push(one);
  }
  close();
  return runs;
}

const MANY = { "opened-running": "chat.line.openedMany", "opened-finished": "chat.line.finishedMany", compacted: "chat.line.compactedTimes" } as const;

function runLine(lines: readonly EventLine[]): EventLine {
  const { icon, group } = lines[0]!, count = lines.length, { kind, bot } = group!;
  const more = { icon, ring: lines.some(({ ring }) => ring), arrow: true };
  if (kind === "messages") return namingBots("chat.line.messagesWith", [bot!], more, { count: String(count) });
  return line(icon, t(MANY[kind], { count }), more);
}

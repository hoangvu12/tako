import type { IconName } from "@/components/atoms/icons/Icon";
import type { TileArt } from "@/components/atoms/icons/ServiceIcon";
import type { Message, OptionCardData } from "@/state/store";
import type { BotRef, WireBotJob, WireEvent, WireOpenedThread } from "../../../../packages/shared/bot-work";
import { PERSON_STOPPED_TURN_NAME } from "../../../../packages/shared/client-cancel";
import { failedTurnCause } from "../../../../packages/shared/failed-turn";
import { statusActivity } from "./activity-runs";
import { formatTime } from "./format-time";
import { activeLocale, t } from "./i18n";
import type { LocaleKey } from "@/locales";
import { isQuestionCard } from "./question-card";
import { peerLine, peerRequest, threadMail, type MailPlace } from "./peer-message";

export type LineIcon =
  | { kind: "bot"; botId?: string; name: string }
  | { kind: "app"; art: TileArt }
  | { kind: "apps"; art: TileArt[] }
  | { kind: "glyph"; name: IconName | "subagent" };

export type DmPlace = { jobId: string } | { time: number } | { threadId: string; messageId: string };

export type LineOpens =
  | { kind: "dm"; withBotId: string; at: DmPlace }
  | { kind: "thread"; botId: string; threadId: string; name: string; messageId?: string }
  | { kind: "bot"; botId: string }
  | { kind: "settings"; botId: string }
  | { kind: "job"; job: { id: string; name: string } }
  | { kind: "text"; text: string }
  | { kind: "message" };

export type LineGroup = "opened-running" | "opened-finished" | "asked-going" | "asked-replied";

export type NamedBot = Omit<BotRef, "botId"> & Partial<Pick<BotRef, "botId">>;
export type LinePart = string | { bots: readonly NamedBot[]; words: string };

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
  group?: { kind: LineGroup; subject: string; bot?: NamedBot };
}

const SUBAGENT: LineIcon = { kind: "glyph", name: "subagent" };
const glyph = (name: IconName): LineIcon => ({ kind: "glyph", name });
const face = (bot: BotRef): LineIcon => ({ kind: "bot", botId: bot.botId, name: bot.name });

function line(icon: LineIcon | null, words: string, more: Partial<Omit<EventLine, "icon" | "words">> = {}): EventLine {
  const ring = more.ring ?? false;
  return { icon, words, tone: "quiet", ...more, ring, arrow: more.arrow ?? (Boolean(more.opens) && !ring) };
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

function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const [value, unit] = minutes >= 1 ? [minutes, "minute"] : [Math.max(1, Math.round(ms / 1000)), "second"];
  return new Intl.NumberFormat(activeLocale(), { style: "unit", unit, unitDisplay: "short" }).format(value);
}

const GOING: ReadonlySet<WireBotJob["state"]> = new Set(["waiting", "offline", "working", "needs-answer", "needs-ok"]);

function jobLine(job: WireBotJob): EventLine {
  const { peer } = job;
  const opens: LineOpens = job.at
    ? { kind: "thread", botId: job.at.botId, threadId: job.at.threadId, messageId: job.at.messageId, name: peer.name }
    : { kind: "dm", withBotId: peer.botId, at: { jobId: job.id } };
  const by = job.stoppedBy;
  if (job.side === "received") {
    const going = GOING.has(job.state);
    if (job.state === "stopped") return by?.kind === "bot" ? namingBots("chat.line.stoppedThis", [by], { opens }) : line(face(peer), t("chat.line.youStoppedThis"), { opens });
    return namingBots(job.state === "replied" || job.state === "withheld" ? "chat.line.repliedTo" : "chat.line.from", [peer], { opens, ring: going });
  }
  const asked = (key: LocaleKey, more: MoreOfLine = {}) => namingBots(key, [peer], { opens, ...more });
  switch (job.state) {
    case "waiting":
    case "working":
      return asked(job.redoOf ? "chat.line.messagedAgain" : "chat.line.messaged",
        { ring: true, ...(job.redoOf ? {} : { group: { kind: "asked-going" as const, subject: peer.botId, bot: peer } }) });
    case "offline": return asked("chat.line.offline", { ring: true });
    case "needs-answer": return asked("chat.line.needsAnswer");
    case "needs-ok": return asked("chat.line.needsOk");
    case "replied": return asked("chat.line.replied", { group: { kind: "asked-replied", subject: peer.botId, bot: peer } });
    case "failed": return asked("chat.line.failed", { tone: "failed" });
    case "withheld": return asked("chat.line.withheld", { tone: "failed" });
    case "stopped": return asked(by?.kind === "bot" ? "chat.line.stopped" : "chat.line.youStopped");
  }
}

export function endedJobLine(job: WireBotJob, worker: BotRef): EventLine | null {
  const failed = { tone: "failed" as const, ...(job.why ? { opens: { kind: "text" as const, text: job.why } } : {}) };
  switch (job.state) {
    case "failed": return namingBots("chat.line.failed", [worker], failed);
    case "withheld": return namingBots("chat.line.withheld", [worker], failed);
    case "stopped": return job.stoppedBy?.kind === "bot" ? namingBots("chat.line.stoppedThis", [job.stoppedBy]) : line(null, t("chat.line.youStoppedThis"));
    default: return null;
  }
}

function openedLine(opened: WireOpenedThread): EventLine {
  const name = opened.title;
  const more = { opens: { kind: "thread" as const, botId: opened.botId, threadId: opened.threadId, name } };
  const group = (kind: LineGroup) => ({ group: { kind, subject: opened.threadId } });
  switch (opened.state) {
    case "running":
      return line(SUBAGENT, opened.device ? t("chat.line.openedOn", { name, device: opened.device }) : t("chat.line.opened", { name }),
        { ...more, ring: true, ...(opened.device ? {} : group("opened-running")) });
    case "finished": return line(SUBAGENT, t("chat.line.finished", { name }), { ...more, ...group("opened-finished") });
    case "failed": return line(SUBAGENT, t("chat.line.failed", { name }), { ...more, tone: "failed" });
    case "stopped":
      return line(SUBAGENT, opened.stoppedBy?.kind === "bot" ? t("chat.line.stopped", { name }) : t("chat.line.youStopped", { name }), more);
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
      return line(icon, event.state === "done" ? t(WAITED[event.for], { time: duration(event.ms ?? 0) }) : t(WAIT_STOPPED[event.for]), why);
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
    case "answered-for-you": return namingBots("chat.line.answeredForYou", [event.peer]);
  }
}

function lineBeforeBotJobs(message: Message, botId: string): EventLine | null {
  const ref = message.threadRef, tool = message.tool;
  if (!ref || !tool) return null;
  const at = { time: message.at };
  const thread: LineOpens = { kind: "thread", botId: ref.botId, threadId: ref.threadId, name: ref.title };
  if (ref.subagent || ref.botId === botId) return line(SUBAGENT, t("chat.line.opened", { name: ref.title }), { opens: thread });
  if (!message.handoff && !message.roomRequest) return line(SUBAGENT, tool.name, { opens: thread, ...(tool.ok === false ? { tone: "failed" as const } : {}) });
  const opens: LineOpens = { kind: "dm", withBotId: ref.botId, at };
  const from = message.from;
  if (message.roomRequest?.phase === "result" && from?.name) {
    const peer = { botId: from.botId ?? ref.botId, name: from.name };
    return tool.ok === false ? namingBots("chat.line.failed", [peer], { opens, tone: "failed" })
      : namingBots("chat.line.replied", [peer], { opens });
  }
  const to = message.handoff?.to;
  if (to && tool.ok !== false) return namingBots("chat.line.messaged", [to], { opens });
  return line({ kind: "bot", botId: ref.botId, name: ref.title }, tool.name, { opens, ...(tool.ok === false ? { tone: "failed" as const } : {}) });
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
  if (mail.kind === "result") return line(SUBAGENT, t(mail.ok ? "chat.line.finished" : "chat.line.failed", { name: mail.title }), { opens, ...(mail.ok ? {} : { tone: "failed" as const }) });
  return namingBots(mail.kind === "brief" ? "chat.line.openedBy" : "chat.line.from", [{ botId: mail.botId, name: mail.name ?? "" }], { opens });
}

export interface LinePlace extends MailPlace {
  botId: string;
}

export function eventOf(message: Message, place: LinePlace): EventLine | null {
  if (message.forModel) return null;
  if (message.botJob) return jobLine(message.botJob);
  if (message.opened) return openedLine(message.opened);
  if (message.event) return appLine(message.event);
  if (message.kind === "compacted" && message.compacted) {
    const { state, summary } = message.compacted;
    const words = state === "running" ? t("chat.line.compacting") : state === "done" ? t("chat.line.compacted") : t("chat.compacted.stopped");
    return line(glyph("layers"), words, { ring: state === "running", ...(summary?.trim() ? { opens: { kind: "message" as const } } : {}) });
  }
  if (message.kind === "activity") {
    if (message.threadRef) return lineBeforeBotJobs(message, place.botId);
    const tool = message.tool;
    if (tool?.partial && !tool.owned && failedTurnCause(tool.name) !== null) {
      return line(glyph("exclamation-circle"), t("chat.line.partlyDone"), { opens: { kind: "text", text: failedTurnCause(tool.name) ?? tool.name } });
    }
    return statusLine(message);
  }
  if (message.kind === "text") {
    const asked = peerRequest(message, place.botId);
    if (asked) return namingBots("chat.line.from", [asked], { opens: { kind: "message" } });
  }
  if (message.role === "user" && message.kind === "text") {
    const mail = mailLine(message, place);
    if (mail) return mail;
    const peer = peerLine(message);
    if (peer && peer.botId !== place.botId && !message.sender) {
      return namingBots("chat.line.from", [peer], { opens: { kind: "message" } });
    }
  }
  return null;
}

export function settledCardLine(card: OptionCardData, asker: BotRef): EventLine | null {
  const settled = card.answered || card.dismissed || card.expired || card.stopped;
  if (!card.requestId || !settled) return null;
  const icon = face(asker);
  const asked = [...new Set([card.title, card.subtitle].map((part) => part?.trim()).filter(Boolean))];
  const said = (answer?: string) => {
    const text = [...asked, ...(answer?.trim() ? [answer.trim()] : [])].join("\n");
    return text ? { opens: { kind: "text" as const, text } } : {};
  };
  if (card.expired || card.stopped) return namingBots("chat.line.noAnswer", [asker], said());
  if (isQuestionCard(card)) {
    return card.dismissed && !card.answeredText ? line(icon, t("chat.line.youSkipped"), said()) : namingBots("chat.line.youAnswered", [asker], said(card.answeredText));
  }
  return line(icon, card.answered === "allow" ? t("chat.line.youAllowed") : t("chat.line.youDenied"), said());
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
    const joins = group && open && open.lines[0]!.group!.kind === group.kind
      && (!group.kind.startsWith("asked") || open.lines.every((other) => other.group!.subject !== group.subject));
    if (!joins) close();
    if (!group) continue;
    open ??= { rows: [], lines: [] };
    open.rows.push(row);
    open.lines.push(one);
  }
  close();
  return runs;
}

const MANY = {
  "opened-running": "chat.line.openedMany", "opened-finished": "chat.line.finishedMany",
  "asked-going": "chat.line.messagedBots", "asked-replied": "chat.line.repliedBots",
} as const;
const NAMED = { "asked-going": "chat.line.messaged", "asked-replied": "chat.line.replied" } as const;

function runLine(lines: readonly EventLine[]): EventLine {
  const first = lines[0]!, { kind } = first.group!, count = lines.length;
  const more = { ring: first.ring, arrow: !first.ring };
  if (kind !== "asked-going" && kind !== "asked-replied") return line(first.icon, t(MANY[kind], { count }), more);
  const bots = lines.flatMap((one) => one.group!.bot ?? []);
  return count === 2 ? namingBots(NAMED[kind], bots, more) : saying(MANY[kind], [{ bots, words: t("chat.line.manyBots", { count }) }], more);
}

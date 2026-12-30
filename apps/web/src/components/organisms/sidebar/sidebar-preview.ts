import { forwardedAndNote } from "../../../../../../packages/shared/forwarded";
import { approvalCardOutcome } from "@/components/organisms/message-cards/ApprovalCard";
import { lineOfVoiceCard } from "@/components/organisms/voice/own/in-chat/line";
import type { Bot, InstanceInfo, Message } from "@/state/store";
import type { RoutineRunCardData } from "../../../../../../packages/shared/routine-run";
import { peerLine } from "@/lib/peer-message";
import { isLineOfItsOwn } from "@/lib/activity-runs";
import { busyOnRow, inGroupChat } from "@/lib/bot-row";
import { eventOf } from "@/lib/event-of";
import { isReceipt } from "@/lib/receipts";
import { hiddenChatLine } from "@/lib/hidden-chat-line";
import { activityPreview, botEngine, failedTurnCause, STATUS_MARKER } from "@/lib/failed-turn";
import { t } from "@/lib/i18n";
import { projectOf } from "@/lib/project-groups";
import type { WireProject } from "../../../../../../packages/shared/projects";
import { waitLabel } from "@/lib/started-work";
import { appActionLine } from "@/lib/app-action";
import { lowerFirst } from "@/lib/lower-first";
import { scriptToDo } from "@/lib/script-list";
import { sidebarConnectorPreview } from "@/lib/sidebar-layout";
import { plainPreviewText } from "@/lib/plain-preview";
import { splitTranscriptAttachments } from "@/lib/composer-attachments";
import { isAutoApprovalChip } from "../../../../../../packages/shared/auto-approval";
import { isClientCancellation, isStoppedTurnName } from "../../../../../../packages/shared/client-cancel";
import { apartThread } from "../../../../../../packages/shared/wire";
import { openPersonWait, restingOnPerson, type PersonWait } from "../../../../../../packages/shared/person-wait";

function isAutoApprovalReceipt(message: { kind: string; tool?: { name?: string } }): boolean {
  return message.kind === "activity" && isAutoApprovalChip(message.tool?.name);
}

export function lastPreviewable(messages: readonly Message[] | undefined): Message | undefined {
  return messages?.findLast(previewable);
}

function previewable(message: Message): boolean {
  return !isReceipt(message) && message.kind !== "screen" && !isAutoApprovalReceipt(message) && !hiddenChatLine(message);
}

function withUnknownInOrder(messages: Message[], others: Message[]): Message[] {
  const known = new Set(messages.map((message) => message.id));
  const unknown = others.filter((message) => !known.has(message.id));
  return unknown.length ? [...messages, ...unknown].sort((a, b) => a.at - b.at) : messages;
}

export function sidebarPreviewMessages(owner: { threadId?: string; tasks?: Bot["tasks"]; messages: Message[]; previewMessages?: Message[]; transcriptLoaded?: boolean; transcriptStale?: boolean }): Message[] {
  if (inGroupChat(owner)) return owner.previewMessages ?? [];
  if (!owner.previewMessages?.length) return owner.messages;
  if (owner.transcriptStale) {
    return withUnknownInOrder(owner.messages, owner.previewMessages);
  }
  if (owner.transcriptLoaded !== false) return withNewerPreview(owner.messages, owner.previewMessages);
  const rows = new Map(owner.previewMessages.map((message) => [message.id, message]));
  for (const message of owner.messages) rows.set(message.id, message);
  return [...rows.values()];
}

export function withNewerPreview(messages: Message[], previewMessages: Message[] | undefined): Message[] {
  if (!previewMessages?.length) return messages;
  const edge = lastPreviewable(messages)?.at ?? 0;
  return withUnknownInOrder(messages, previewMessages.filter((message) => message.at > edge));
}

export function botMatches(bot: Bot, visible: Message[], instances: InstanceInfo[], query: string, projects: readonly WireProject[]): boolean {
  const found = (text: string | undefined) => text?.toLowerCase().includes(query) === true;
  return found(bot.name) || found(bot.title) || found(botPreview(bot, visible, instances))
    || bot.tasks?.some((task) => (!apartThread(task) && found(task.title)) || (task.archivedAt === undefined && !task.routineRunId && found(projectOf(projects, task)?.name))) === true;
}

export function botPreview(bot: Bot, visible: Message[], instances: InstanceInfo[]): string {
  if (bot.activity === "waiting-on-you") return t("sidebar.preview.waiting");
  if (bot.waitingForTeammates) return waitLabel(bot, "sidebar.preview.waitingOnTeammate");
  if (busyOnRow(bot)) return t("sidebar.preview.working");
  return lastLine(bot, visible, instances);
}

function plainStep(message: Message): boolean {
  const tool = message.kind === "activity" ? message.tool : undefined;
  if (!tool || isLineOfItsOwn(message)) return false;
  const replySaysWhatFailed = tool.partial && tool.owned;
  if (replySaysWhatFailed) return true;
  return failedTurnCause(tool.name) === null && !isStoppedTurnName(tool.name) && !STATUS_MARKER.test(tool.name);
}

function quotedLine(messages: readonly Message[], last: Message): Message {
  if (!plainStep(last)) return last;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]!;
    if (hiddenChatLine(message)) continue;
    if (message.role === "user") break;
    if (message.kind !== "activity" && !isReceipt(message) && message.kind !== "screen") return message;
  }
  return last;
}

export function openWait(bot: Pick<Bot, "busy">, visible: Message[]): PersonWait | undefined {
  return bot.busy ? openPersonWait(visible) : restingOnPerson(visible);
}

export function askLine(wait: PersonWait): string {
  const name = plainPreviewText(wait.label);
  if (!name) return "";
  if (wait.kind === "sign-in") return t("ambient.ask.signIn", { name });
  if (wait.kind === "password") return t("ambient.ask.password", { name });
  if (wait.kind === "connect") return t("ambient.ask.connect", { name });
  if (wait.kind === "review") return t("ambient.ask.review", { name });
  return name;
}

export function jobAsk(visible: readonly Message[]): NonNullable<NonNullable<Message["botJob"]>["at"]> | undefined {
  return visible.findLast((message) => message.botJob?.side === "received" && message.botJob.at)?.botJob?.at;
}

const untilBotsLastLine = (visible: Message[]): Message[] => visible.slice(0, visible.findLastIndex(({ role }) => role !== "user") + 1);

export function waitingLine(bot: Bot, visible: Message[], instances: InstanceInfo[]): string {
  const asksElsewhere = bot.tasks?.some((task) => task.threadId === bot.threadId && task.activity !== "waiting-on-you");
  if (asksElsewhere) return plainPreviewText(jobAsk(visible)?.label ?? "");
  const wait = openWait(bot, visible);
  const waiting = wait && visible.find(({ id }) => id === wait.messageId)?.card, card = wait?.kind === "approval" ? waiting : undefined;
  if (waiting?.script) return lowerFirst(scriptToDo(waiting));
  if (card?.computer) return t("approval.computer.use", { computer: card.computer.name });
  return appActionLine(card) || (wait && askLine(wait)) || plainPreviewText(jobAsk(visible)?.label ?? "") || lastLine(bot, untilBotsLastLine(visible), instances);
}

type SentFile = { kind: string; mime: string; name?: string };
type Said = { words: string; sent: readonly SentFile[] };

const saidIn = new WeakMap<Message, Said>();

function readSaid(message: Message): Said {
  const { role, attachments = [] } = message, text = forwardedAndNote(message);
  if (role !== "user") return { words: plainPreviewText(text), sent: attachments };
  const { display, images, files } = splitTranscriptAttachments(text);
  const typed = (kind: "image" | "file") => ({ name }: { name: string }): SentFile => ({ kind, mime: "", name });
  return { words: plainPreviewText(display), sent: [...images.map(typed("image")), ...files.map(typed("file")), ...attachments] };
}

function saidLine(message: Message): string {
  const said = saidIn.get(message) ?? readSaid(message);
  saidIn.set(message, said);
  return said.words || sentPreview(said.sent);
}

export function lastLine(bot: Bot, visible: Message[], instances: InstanceInfo[]): string {
  const newest = lastPreviewable(visible);
  if (!newest) return "";
  const last = quotedLine(visible, newest);
  if (last.kind === "options" && last.card) {
    if (last.helperIntro) return t(bot.chiefOfStaff ? "helperIntro.single" : "helperIntro.hi.helper", { name: bot.name });
    return (last.card.requestId && last.card.tool && !last.card.questionRequest && approvalCardOutcome(last.card)) || last.card.title;
  }
  if (isLineOfItsOwn(last)) return eventOf(last, { botId: bot.id })?.words ?? "";
  if (last.kind === "activity" && last.tool) return activityPreview(last.tool, botEngine(bot, instances));
  if (last.kind === "connector" && last.connector) return sidebarConnectorPreview(last.connector, t);
  if (last.ownVoice) return lineOfVoiceCard(last.ownVoice);
  if (last.kind === "routine.run" && last.routineRun) return automationRunPreview(last.routineRun);
  const peer = peerLine(last);
  if (peer) return `${peer.name}: ${plainPreviewText(peer.body)}`;
  if (last.role !== "user" && isClientCancellation(last.text ?? "")) return t("chat.turnStopped");
  return saidLine(last);
}

type SentKind = "pdf" | "spreadsheet" | "video" | "image" | "audio" | "document" | "file";

const SENT = {
  pdf: ["sidebar.preview.sent.pdf.one", "sidebar.preview.sent.pdf.many"],
  spreadsheet: ["sidebar.preview.sent.spreadsheet.one", "sidebar.preview.sent.spreadsheet.many"],
  video: ["sidebar.preview.sent.video.one", "sidebar.preview.sent.video.many"],
  image: ["sidebar.preview.sent.image.one", "sidebar.preview.sent.image.many"],
  audio: ["sidebar.preview.sent.audio.one", "sidebar.preview.sent.audio.many"],
  document: ["sidebar.preview.sent.document.one", "sidebar.preview.sent.document.many"],
  file: ["sidebar.preview.sent.file.one", "sidebar.preview.sent.file.many"],
} as const satisfies Record<SentKind, readonly [string, string]>;

function sentKind(attachment: SentFile): SentKind {
  const mime = attachment.mime.toLowerCase();
  const name = (attachment.name ?? "").toLowerCase();
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  if (attachment.kind === "image" || mime.startsWith("image/")) return "image";
  if (attachment.kind === "audio" || mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (/spreadsheet|excel|csv|tab-separated/.test(mime) || ["csv", "tsv", "xls", "xlsx", "ods", "numbers"].includes(ext)) return "spreadsheet";
  if (/wordprocessing|msword|opendocument\.text|rtf/.test(mime) || ["doc", "docx", "odt", "rtf", "pages"].includes(ext)) return "document";
  return "file";
}

export function sentPreview(attachments: readonly SentFile[]): string {
  if (!attachments.length) return "";
  const kinds = new Set(attachments.map(sentKind));
  const kind = kinds.size === 1 ? [...kinds][0]! : "file";
  const count = attachments.length;
  return t(SENT[kind][count === 1 ? 0 : 1], { count });
}

const RUN_PREVIEW = {
  completed: "automations.preview.finished", failed: "automations.preview.failed", waiting: "automations.preview.needsYou",
  cancelled: "automations.preview.stopped", missed: "automations.preview.missed", running: "automations.preview.running", queued: "automations.preview.running",
} as const satisfies Record<RoutineRunCardData["status"], string>;

export function automationRunPreview(run: Pick<RoutineRunCardData, "routineName" | "status">): string {
  return t(RUN_PREVIEW[run.status], { name: run.routineName });
}

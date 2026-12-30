import { basename, join } from "node:path";
import { Readable } from "node:stream";

import type { ChatDocumentCard } from "../../../packages/shared/documents.ts";
import { documentFileName, type DocumentWithContent } from "../../../packages/shared/documents.ts";
import { canForward, type Forwarded, type ForwardedPart, type ForwardReady } from "../../../packages/shared/forwarded.ts";
import { APP_LIMITS } from "../../../packages/shared/app.ts";
import { TAKO_COLOR_NAMES, type TakoColor } from "../../../packages/shared/wire.ts";
import { escapeAttribute, splitTranscriptAttachments } from "../../web/src/lib/composer-attachments.ts";
import type { AppDocs } from "../app-docs.ts";
import { ATTACHMENTS_DIR, saveFile } from "../attachments.ts";
import { deliveredCopy, saveBotAttachment } from "../bot-attachment.ts";
import { messageFileTargets, messageImageTargetAt, referencedFileName, renderedMarkdownTargets, withoutFileLinks } from "../message-file.ts";
import type { Message } from "../store.ts";
import { linksIn, PICTURE_IN_REPLY } from "../sent-things/read-message.ts";
import { packedChatPage, packPage } from "./page-parcel.ts";

export interface ForwardSource {
  message: Message;
  messages: readonly Message[];
  bot: { id: string; name: string; color: TakoColor };
  roots: readonly string[];
  docs: AppDocs;
  document(card: ChatDocumentCard): DocumentWithContent | null;
}

type Shared = { kind: "image" | "file"; path: string; name: string };

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const lineOf = ({ kind, path, name }: Shared): string => `<attached-${kind} path="${escapeAttribute(path)}" name="${escapeAttribute(name)}" />`;

function filesOfPersonsLine(text: string): { words: string; files: Shared[] } {
  const { display, images, files } = splitTranscriptAttachments(text);
  return {
    words: display,
    files: [...images.map((image) => ({ kind: "image" as const, ...image })), ...files.map((file) => ({ kind: "file" as const, ...file }))],
  };
}

async function linkedFile({ message, messages, roots }: ForwardSource, target: string): Promise<Shared | null> {
  try {
    const { attachment } = await saveBotAttachment({ path: target, roots });
    const name = referencedFileName(target) ?? "file";
    return attachment.kind === "audio" ? { kind: "file", path: attachment.path, name } : { kind: attachment.kind, path: attachment.path, name: attachment.name ?? name };
  } catch {
    const name = referencedFileName(target);
    const copy = name ? deliveredCopy(messages, message, name) : null;
    return copy && { kind: copy.kind, path: copy.path, name: copy.name ?? name! };
  }
}

function attachedFiles({ attachments = [] }: Message): Shared[] {
  return attachments.map((attachment) => attachment.kind === "audio"
    ? { kind: "file", path: attachment.path, name: `voice-note${attachment.path.slice(attachment.path.lastIndexOf("."))}` }
    : { kind: attachment.kind, path: attachment.path, name: attachment.name ?? "picture" });
}

export const filesOf = (message: Message): Shared[] => message.role === "user" ? filesOfPersonsLine(message.text ?? "").files : attachedFiles(message);

async function filesOfBotsLine(source: ForwardSource): Promise<{ words: string; files: Shared[] }> {
  const text = source.message.text ?? "";
  const files = attachedFiles(source.message);
  const attached = new Set(files.map(({ name }) => name));
  const missing = new Set<string>();
  for (const target of messageFileTargets(text)) {
    if (attached.has(referencedFileName(target) ?? "")) continue;
    const file = await linkedFile(source, target);
    if (file) files.push(file);
    else missing.add(target);
  }
  return { words: withoutFileLinks(text, missing), files };
}

async function documentReady(source: ForwardSource, card: ChatDocumentCard, forwarded: Forwarded): Promise<ForwardReady> {
  const document = source.document(card);
  if (!document) throw fail(404, "This document was deleted.");
  if (document.kind === "html") {
    const packed = await packPage({ title: document.title.slice(0, APP_LIMITS.title), html: document.content, bytes: document.bytes, files: {} });
    return { forwarded, attachments: [lineOf({ kind: "file", ...packed })], hasPage: true };
  }
  const saved = await saveFile(Readable.from([Buffer.from(document.content)]), documentFileName(document.title, document.kind), document.kind === "sheet" ? "text/csv" : "text/markdown");
  return { forwarded, attachments: [lineOf({ kind: "file", ...saved })] };
}

function pictureInReply({ role, text = "" }: Message, address: string | null): Shared | null {
  if (role !== "bot" || !address?.startsWith(PICTURE_IN_REPLY) || !renderedMarkdownTargets(text).includes(address)) return null;
  return { kind: "image", path: join(ATTACHMENTS_DIR, basename(address)), name: "picture" };
}

async function onePart(source: ForwardSource, part: ForwardedPart, forwarded: Forwarded): Promise<ForwardReady> {
  const { message } = source;
  if ("url" in part) {
    if (!linksIn(message).some(({ url }) => url === part.url)) throw fail(404, "This link is no longer there.");
    return { forwarded: { ...forwarded, text: part.url }, attachments: [] };
  }
  const path = "path" in part ? part.path : messageImageTargetAt(message.text ?? "", part.offset);
  const stored = filesOf(message);
  const linked = path !== null && message.role === "bot" && messageFileTargets(message.text ?? "").includes(path);
  const file = stored.find((one) => one.path === path) ?? pictureInReply(message, path) ?? (linked ? await linkedFile(source, path) : null);
  if (!file) throw fail(404, "This file is no longer there.");
  return { forwarded, attachments: [lineOf(file)] };
}

export async function readyToForward(source: ForwardSource, part?: ForwardedPart): Promise<ForwardReady> {
  const { message, bot } = source;
  if (!part && !canForward(message)) throw fail(409, "This message can't be forwarded.");
  const { botId, name, color } = message.from ?? { botId: bot.id, name: bot.name, color: bot.color };
  const { text: passedOn, ...first }: Forwarded = message.forwarded
    ?? { from: { botId, name, color: TAKO_COLOR_NAMES.find((known) => known === color) ?? bot.color }, by: message.role === "user" ? "person" : "bot" };
  if (part) return onePart(source, part, first);
  if (message.document) return documentReady(source, message.document, first);
  const { words, files } = message.role === "user" ? filesOfPersonsLine(message.text ?? "") : message.app ? { words: "", files: [] } : await filesOfBotsLine(source);
  const text = message.forwarded ? passedOn : words.trim();
  const attachments = files.map(lineOf);
  if (message.app) attachments.push(lineOf({ kind: "file", ...await packedChatPage(source.docs, message.app) }));
  if (!text && !attachments.length) throw fail(404, "The files of this message are no longer there.");
  return { forwarded: { ...first, ...(text ? { text } : {}) }, attachments, ...(message.app ? { hasPage: true as const } : {}) };
}

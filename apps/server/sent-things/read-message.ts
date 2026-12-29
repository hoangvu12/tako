import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { basename, join } from "node:path";
import { fromMarkdown } from "mdast-util-from-markdown";

import { closeUnclosedFileLinks } from "../../../packages/shared/markdown-unclosed-destinations.ts";
import { windowsPathDestinations } from "../../../packages/shared/markdown-windows-paths.ts";
import { cutPullRequests, splitReplyBlocks } from "../../../packages/shared/formatted-reply.ts";
import { linkRanges } from "../../../packages/shared/link-ranges.ts";
import { onlyLinkIn } from "../../../packages/shared/lone-link.ts";
import type { SentWhat } from "../../../packages/shared/sent-things.ts";
import { ATTACHMENTS_DIR } from "../attachments.ts";
import { isLocalTarget, messageImageTargetAt, referencedFileName } from "../message-file.ts";
import { storedAttachments } from "../reply-attachments.ts";
import type { Message } from "../store.ts";

export const READER_VERSION = 2;

export type InMessage = Exclude<SentWhat, { kind: "document" }> | { kind: "document-card"; documentId: string };
export interface Held { what: InMessage; same: string; pinned?: true }
export interface HeldThings { by: "bot" | "person"; sender?: string; held: Held[] }

const VIDEO = /\.(?:mp4|m4v|webm|mov)$/i;
const PICTURE_NAME = /^[A-Za-z0-9-]+\.(?:png|jpg|gif|webp)$/;
export const PICTURE_IN_REPLY = "/api/attachments/";
const COMPARED_WHOLE_BYTES = 16 * 1024 * 1024, COMPARED_BYTES = 64 * 1024;

function contentOf(storedName: string): { bytes: number; same: string } | null {
  let file: number | undefined;
  try {
    file = openSync(join(ATTACHMENTS_DIR, storedName), "r");
    const { size } = fstatSync(file), hash = createHash("sha256").update(String(size));
    const compared = size <= COMPARED_WHOLE_BYTES ? size : COMPARED_BYTES;
    for (const start of new Set([0, size - compared])) {
      const part = Buffer.alloc(compared);
      hash.update(part.subarray(0, readSync(file, part, 0, part.length, start)));
    }
    return { bytes: size, same: hash.digest("base64url") };
  } catch {
    return null;
  } finally {
    if (file !== undefined) closeSync(file);
  }
}

const mediaOrFile = (name: string, path: string, kept?: { stored: string; bytes: number }): InMessage =>
  VIDEO.test(name) ? { kind: "video", name, path, ...(kept ? { stored: kept.stored } : {}) } : { kind: "file", name, path, ...(kept ? { bytes: kept.bytes } : {}) };

interface Node { type: string; url?: string; alt?: string | null; identifier?: string; children?: Node[]; position?: { start: { offset?: number } } }

function writtenInReply(text: string): Array<{ isPicture: boolean; url: string; alt: string; offset: number }> {
  const definitions = new Map<string, string>(), found: Node[] = [];
  const visit = (node: Node, isInLink = false) => {
    if (node.type === "definition" && node.identifier && node.url && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
    const isLink = node.type === "link" || node.type === "linkReference";
    if (node.type === "image" || node.type === "imageReference" || (isLink && !isInLink && !node.children?.some(({ type }) => type === "image" || type === "imageReference"))) found.push(node);
    for (const child of node.children ?? []) visit(child, isInLink || isLink);
  };
  visit(fromMarkdown(closeUnclosedFileLinks(text).markdown, { mdastExtensions: [windowsPathDestinations] }) as Node);
  return found.flatMap((node) => {
    const url = node.url ?? definitions.get(node.identifier ?? "");
    return url ? [{ isPicture: node.type.startsWith("image"), url, alt: node.alt ?? "", offset: node.position?.start.offset ?? 0 }] : [];
  });
}

const FULL_PATH = /^(?:\/|~|[a-z]:|file:)/i;
const FILE_OR_PICTURE_WRITTEN = /\]\(|\]: /;

function heldInReply(message: Message, threadId: string, delivered: ReadonlySet<string>): Held[] {
  if (message.role !== "bot" || !message.text || !FILE_OR_PICTURE_WRITTEN.test(message.text)) return [];
  return writtenInReply(message.text).flatMap(({ isPicture, url, alt, offset }): Held[] => {
    if (isPicture && url.startsWith(PICTURE_IN_REPLY)) {
      const name = url.slice(PICTURE_IN_REPLY.length);
      if (!PICTURE_NAME.test(name)) return [];
      const size = message.media?.[name];
      return [{ what: { kind: "picture", path: url, ...(alt ? { name: alt } : {}), ...(size ? { size } : {}) }, same: contentOf(name)?.same ?? name }];
    }
    const name = isLocalTarget(url) ? referencedFileName(url) : null;
    if (!name || delivered.has(name)) return [];
    if (isPicture && messageImageTargetAt(message.text!, offset) !== url) return [];
    const same = FULL_PATH.test(url) ? url : `${threadId} ${url}`;
    return [{ what: isPicture ? { kind: "written-picture", offset, name: alt || name } : mediaOrFile(name, url), same }];
  });
}

const ATTACHED = /^<attached-(?:image|file) .*\/>\s*$/gm;
const WEBHOOK_EVENT = "[UNTRUSTED WEBHOOK EVENT DATA]";

export function linksIn(message: Message): Array<{ url: string; title?: string }> {
  const text = message.text ?? "";
  if (message.role === "user") return text.includes(WEBHOOK_EVENT) ? [] : linkRanges([message.forwarded?.text, text.replace(ATTACHED, "")].filter(Boolean).join("\n")).map(({ href }) => ({ url: href }));
  if (message.role !== "bot") return [];
  if (message.cards) return message.cards.kind === "links" ? message.cards.links.map(({ url, page }) => ({ url, title: page?.title })) : [];
  const alone = onlyLinkIn(text);
  if (alone) return [{ url: alone }];
  return splitReplyBlocks(text).flatMap((block) => {
    if (block.kind === "links") return block.links.map(({ url, written }) => ({ url, title: written?.title }));
    return block.kind === "prose" ? cutPullRequests(block, "all").flatMap((part) => (part.kind === "pull" ? [{ url: part.pull.url }] : [])) : [];
  });
}

const heldLinks = (message: Message): Held[] => linksIn(message).flatMap(({ url, title }) =>
  URL.canParse(url) ? [{ what: { kind: "link", url, ...(title ? { title } : {}) }, same: new URL(url).href }] : []);

const MAY_NAME_A_SITE = /[a-z\d]\.[a-z]/i;
const MAY_HOLD_SOMETHING = /<attached-|\]\(|\]: |:\/\/|www\./;
export const holdsSomethingSent = (message: Message): boolean =>
  message.kind === "app" || Boolean(message.forwarded) || message.cards?.kind === "links" || Boolean(message.document || message.attachments?.length) || (message.kind === "text" && (MAY_HOLD_SOMETHING.test(message.text ?? "") || (message.role === "user" && MAY_NAME_A_SITE.test(message.text ?? ""))));

const isKeptFromThePerson = (message: Message): boolean =>
  Boolean(message.forModel || message.autoSummary || message.routineStart || message.peerAsk || message.peerResume || message.roomRequest || message.aside) || message.via === "call";

export function readMessage(message: Message, threadId: string): HeldThings | null {
  if (isKeptFromThePerson(message)) return null;
  const held: Held[] = [];
  if (message.app?.doc) held.push({ what: { kind: "page", title: message.app.title, source: message.app.source }, same: `page ${message.id}` });
  if (message.document) held.push({ what: { kind: "document-card", documentId: message.document.id }, same: message.document.id });
  if (message.kind === "text") {
    const attached = storedAttachments(message);
    for (const { kind, path, name: said } of attached) {
      const stored = basename(path), content = contentOf(stored), same = content?.same ?? stored;
      const name = said === stored ? undefined : said;
      const size = message.media?.[stored];
      if (kind === "image") held.push({ what: { kind: "picture", path, ...(name ? { name } : {}), ...(size ? { size } : {}) }, same });
      else held.push({ what: mediaOrFile(said, path, content ? { stored, bytes: content.bytes } : undefined), same });
    }
    held.push(...heldInReply(message, threadId, new Set(attached.map(({ name }) => name))));
  }
  if (message.kind === "text" || message.cards) held.push(...heldLinks(message));
  if (!held.length) return null;
  for (const part of message.libraryPins ?? []) if (held[part]) held[part].pinned = true;
  const sender = message.relayed ? message.sender?.name : undefined;
  return { by: message.role === "bot" ? "bot" : "person", ...(sender ? { sender } : {}), held };
}

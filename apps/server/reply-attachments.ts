import { statSync } from "node:fs";
import { TURN_IMAGE_MAX_COUNT, TURN_IMAGE_MAX_BYTES } from "../../packages/shared/upload-limits.ts";
import { basename, dirname, resolve } from "node:path";

import { decodeAttachmentAttribute, escapeAttribute } from "../web/src/lib/composer-attachments.ts";
import { ATTACHMENTS_DIR } from "./attachments.ts";
import type { TurnImageInput } from "./contracts.ts";
import type { Message } from "./store.ts";
import { extractTurnImages } from "./turn-images.ts";

type Quoted = { kind: "image" | "file"; path: string; name: string };

const TAG_LINE = /^[\t ]*<attached-(image|file)[\t ]+path="([^"\r\n]*)"(?:[\t ]+name="([^"\r\n]*)")?[\t ]*\/>[\t ]*$/gm;
const QUOTED_MAX = 10;

export const QUOTED_ATTACHMENTS_INTRO = "The quoted message's attachments, here again so you can look at them:";
const QUOTED_IMAGE_ATTACHED = "[A picture from the quoted message, attached to this message.]";
export const QUOTED_IMAGE_OVER_BUDGET = "[An image from the quoted message was left out: this message already carries as many images as one turn can.]";

function goneNote(item: Quoted): string {
  return `[The quoted message's ${item.kind === "image" ? "image" : "file"} "${item.name}" is no longer stored, so it can't be shown.]`;
}

export function storedAttachments(target: Pick<Message, "role" | "text" | "attachments">, dir = ATTACHMENTS_DIR): Quoted[] {
  const store = resolve(dir);
  const found = new Map<string, Quoted>();
  for (const attachment of target.attachments ?? []) {
    if (attachment.kind !== "image" && attachment.kind !== "file") continue;
    found.set(resolve(attachment.path), { kind: attachment.kind, path: attachment.path, name: attachment.name ?? basename(attachment.path) });
  }
  if (target.role === "user" && target.text?.includes("<attached-")) {
    for (const match of target.text.matchAll(TAG_LINE)) {
      const path = decodeAttachmentAttribute(match[2]!);
      if (!path || path.includes("\0") || dirname(resolve(path)) !== store) continue;
      found.set(resolve(path), { kind: match[1] as Quoted["kind"], path, name: match[3] ? decodeAttachmentAttribute(match[3]) : basename(path) });
    }
  }
  return [...found.values()];
}

export const quotedAttachments = (target: Parameters<typeof storedAttachments>[0], dir = ATTACHMENTS_DIR): Quoted[] => storedAttachments(target, dir).slice(0, QUOTED_MAX);

function stored(path: string): boolean {
  try { return statSync(path).isFile(); } catch { return false; }
}

export function quotedAttachmentLines(target: Pick<Message, "role" | "text" | "attachments">, dir = ATTACHMENTS_DIR): string[] {
  const items = quotedAttachments(target, dir);
  if (!items.length) return [];
  return [QUOTED_ATTACHMENTS_INTRO, ...items.map((item) => stored(item.path)
    ? `<attached-${item.kind} path="${escapeAttribute(item.path)}" name="${escapeAttribute(item.name)}" />`
    : goneNote(item))];
}

export function withQuotedImages(
  text: string,
  current: readonly TurnImageInput[],
  native: boolean,
  options: { attachmentsDir?: string } = {},
): { text: string; images: TurnImageInput[] } {
  const lines = text.split("\n");
  const intro = lines.indexOf(QUOTED_ATTACHMENTS_INTRO);
  if (!native || intro < 0) return { text, images: [] };
  let count = TURN_IMAGE_MAX_COUNT - current.length;
  let bytes = TURN_IMAGE_MAX_BYTES - current.reduce((total, image) => total + image.bytes, 0);
  const images: TurnImageInput[] = [];
  for (let index = intro + 1; index < lines.length && /^(<attached-|\[)/.test(lines[index]!); index += 1) {
    const line = lines[index]!;
    if (!line.startsWith("<attached-image")) continue;
    const item = extractTurnImages(line, { attachmentsDir: options.attachmentsDir, maxCount: Infinity, maxBytes: Infinity });
    const image = item.images[0];
    if (!image) { lines[index] = item.text; continue; }
    if (count < 1 || image.bytes > bytes) { lines[index] = QUOTED_IMAGE_OVER_BUDGET; continue; }
    lines[index] = QUOTED_IMAGE_ATTACHED;
    images.push(image);
    count -= 1;
    bytes -= image.bytes;
  }
  return { text: lines.join("\n"), images };
}

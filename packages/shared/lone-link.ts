import { cutPullRequests } from "./formatted-reply.ts";
import { isPersonalLink } from "./link-preview.ts";
import { linkRanges } from "./link-ranges.ts";
import type { WireMessage } from "./wire.ts";

const ONE_LINK = /^(?:\[[^\]\n]*\]\((https?:\/\/[^\s)]+)\)|<(https?:\/\/[^\s>]+)>|(https?:\/\/\S+))$/;
const FULL_ADDRESS = /^(?:https?:\/\/|www\.)|\//i;

export function onlyLinkIn(text: string): string | null {
  const found = ONE_LINK.exec(text.trim()), url = found?.[1] ?? found?.[2] ?? found?.[3];
  return url && URL.canParse(url) ? url : null;
}

export function linkAlone({ role, kind, text, attachments, replyToId, backup }: Pick<WireMessage, "role" | "kind" | "text" | "attachments" | "replyToId" | "backup">): string | null {
  if (role !== "bot" || kind !== "text" || attachments?.length || replyToId || backup) return null;
  const said = (text ?? "").trim(), url = onlyLinkIn(said);
  if (!url?.startsWith("https://") || isPersonalLink(new URL(url)) || cutPullRequests({ text: said, start: 0 }, "all").some((block) => block.kind === "pull")) return null;
  return url;
}

export interface OwnLink {
  url: string;
  wordsBeside: string;
}

export function ownLinkIn(text: string): OwnLink | null {
  const [link, second] = linkRanges(text);
  if (!link || second) return null;
  if (!URL.canParse(link.href) || isPersonalLink(new URL(link.href))) return null;
  const isAlone = text.trim() === text.slice(link.start, link.end);
  const isAddressAtTheEnd = !text.slice(link.end).trim() && FULL_ADDRESS.test(text.slice(link.start, link.end));
  return { url: link.href, wordsBeside: isAlone || isAddressAtTheEnd ? text.slice(0, link.start).trimEnd() : text };
}

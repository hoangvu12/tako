import { useMemo } from "react";
import { cutPullRequests } from "@/lib/formatted-reply";
import type { Message } from "@/state/store";
import { isPersonalLink } from "../../../../../../../packages/shared/link-preview";
import { LinkList } from "./LinkList";
import { ONE } from "./size";

const ONE_LINK = /^(?:\[[^\]\n]*\]\((https:\/\/[^\s)]+)\)|<(https:\/\/[^\s>]+)>|(https:\/\/\S+))$/;

export function linkAlone({ role, kind, text, attachments, replyToId, backup }: Pick<Message, "role" | "kind" | "text" | "attachments" | "replyToId" | "backup">): string | null {
  if (role !== "bot" || kind !== "text" || attachments?.length || replyToId || backup) return null;
  const said = (text ?? "").trim(), found = ONE_LINK.exec(said), url = found?.[1] ?? found?.[2] ?? found?.[3];
  if (!url || !URL.canParse(url) || isPersonalLink(new URL(url)) || cutPullRequests({ text: said, start: 0 }, "all").some((block) => block.kind === "pull")) return null;
  return url;
}

export const LINK_ALONE_WIDTH = "w-full max-w-none pointer-coarse:max-w-none";

export function LinkAlone({ url, sentAt }: { url: string; sentAt: number }) {
  const links = useMemo(() => [{ id: "0", url }], [url]);
  return <div style={{ height: ONE.height }}><LinkList links={links} sentAt={sentAt} /></div>;
}

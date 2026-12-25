import { useMemo } from "react";
import { cutPullRequests } from "@/lib/formatted-reply";
import type { Message } from "@/state/store";
import type { LinksCard } from "../../../../../../packages/shared/cards/links";
import { CardsMessage } from "../CardsMessage";

const ONE_LINK = /^(?:\[[^\]\n]*\]\((https:\/\/[^\s)]+)\)|<(https:\/\/[^\s>]+)>|(https:\/\/\S+))$/;

export function linkAlone({ role, kind, text, attachments, reactions, replyToId, backup }: Pick<Message, "role" | "kind" | "text" | "attachments" | "reactions" | "replyToId" | "backup">): string | null {
  if (role !== "bot" || kind !== "text" || attachments?.length || reactions?.length || replyToId || backup) return null;
  const said = (text ?? "").trim(), found = ONE_LINK.exec(said), url = found?.[1] ?? found?.[2] ?? found?.[3];
  if (!url || !URL.canParse(url) || cutPullRequests({ text: said, start: 0 }, "all").some((block) => block.kind === "pull")) return null;
  return url;
}

export function LinkAlone({ botId, threadId, message, url }: { botId: string; threadId: string; message: Pick<Message, "id" | "at">; url: string }) {
  const card = useMemo((): LinksCard => ({ kind: "links", v: 1, sentAt: message.at, links: [{ id: "0", url }] }), [message.at, url]);
  return <CardsMessage botId={botId} threadId={threadId} messageId={message.id} card={card} />;
}

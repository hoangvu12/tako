import { useMemo } from "react";
import { cutPullRequests } from "@/lib/formatted-reply";
import type { Message } from "@/state/store";
import type { LinksCard } from "../../../../../../packages/shared/cards/links";
import { lazyScreen } from "../../lazy-screen";
import type { CardProps } from "../view";
import { ONE, type LinksLayout } from "./size";

const ONE_LINK = /^(?:\[[^\]\n]*\]\((https:\/\/[^\s)]+)\)|<(https:\/\/[^\s>]+)>|(https:\/\/\S+))$/;

export function linkAlone({ role, kind, text, attachments, replyToId, backup }: Pick<Message, "role" | "kind" | "text" | "attachments" | "replyToId" | "backup">): string | null {
  if (role !== "bot" || kind !== "text" || attachments?.length || replyToId || backup) return null;
  const said = (text ?? "").trim(), found = ONE_LINK.exec(said), url = found?.[1] ?? found?.[2] ?? found?.[3];
  if (!url || !URL.canParse(url) || cutPullRequests({ text: said, start: 0 }, "all").some((block) => block.kind === "pull")) return null;
  return url;
}

export const LINK_ALONE_WIDTH = "w-[min(354px,100%,max(50%,min(220px,100%_-_82px)))] max-w-none pointer-coarse:max-w-none";

const LAYOUT: LinksLayout = { form: "one", noteLines: 0, width: ONE.widest, height: ONE.height };
const Card = lazyScreen<CardProps<"links", LinksLayout>>("links card", async () => (await import(".")).Card);
const nothingToOpen = () => false;
const alreadyWhole = () => {};

export function LinkAlone({ url, sentAt }: { url: string; sentAt: number }) {
  const card = useMemo((): LinksCard => ({ kind: "links", v: 1, sentAt, links: [{ id: "0", url }] }), [sentAt, url]);
  return <div style={{ height: ONE.height }}><Card card={card} layout={LAYOUT} unfolded={false} unfold={alreadyWhole} openItem={nothingToOpen} /></div>;
}

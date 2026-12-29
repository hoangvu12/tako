import { cn } from "@/lib/cn";
import { linkRanges } from "@/lib/link-ranges";
import { useLinkPreview } from "@/state/server-data/link-previews";
import { siteOf } from "../../../../../../../packages/shared/cards/card";
import { isPersonalLink } from "../../../../../../../packages/shared/link-preview";
import { Photo } from "@/components/organisms/found-cards/frame/Photo";
import { CardRoot, TILE_SURFACE } from "@/components/organisms/found-cards/frame/Shell";
import { SiteIcon } from "@/components/organisms/found-cards/SiteIcon";
import { Opener } from "./Opener";

const FULL_ADDRESS = /^(?:https?:\/\/|www\.)|\//i;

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

export function OwnLinkCard({ url }: { url: string }) {
  const page = useLinkPreview(url), site = siteOf(url), title = page?.title ?? site;
  const picture = (className: string) => page?.image && <Photo src={page.image.src} fit={page.image.logo ? "padded" : "cover"} className={cn("h-full", className)} />;
  return (
    <CardRoot kind="links" className="@container">
      <Opener url={url} className={cn("flex h-[76px] w-full items-center overflow-hidden rounded-card @min-[400px]:h-[60px]", TILE_SURFACE)}>
        {picture("me-3 w-[76px] @min-[400px]:hidden")}
        <span className={cn("me-3 flex w-[76px] shrink-0 items-center justify-center @min-[400px]:me-0 @min-[400px]:w-[60px]", page?.image && "@max-[400px]:hidden")}>
          <SiteIcon site={site} size={36} missingSize={20} className="rounded-lg" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-px pe-3">
          <span dir="auto" title={title} className="line-clamp-2 text-body font-medium [overflow-wrap:anywhere] @min-[400px]:line-clamp-1">{title}</span>
          <span dir="auto" className={cn("[overflow-wrap:anywhere] text-label text-ink-secondary", page?.title ? "line-clamp-1" : "line-clamp-2 @min-[400px]:line-clamp-1")}>{page?.title ? site : url}</span>
        </span>
        {picture("w-[100px] @max-[400px]:hidden")}
      </Opener>
    </CardRoot>
  );
}

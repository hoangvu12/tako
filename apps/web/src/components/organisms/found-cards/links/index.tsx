import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { useLinkPreview } from "@/state/server-data/link-previews";
import { siteOf } from "../../../../../../../packages/shared/cards/card";
import { pageOf, type Link, type LinkPage } from "../../../../../../../packages/shared/cards/links";
import { moneyText } from "../../../../../../../packages/shared/cards/read";
import { Pressable } from "@/components/atoms/Pressable";
import { Photo } from "@/components/organisms/found-cards/frame/Photo";
import { BOX_SURFACE, CardRoot, HAIRLINE, TILE_SURFACE } from "@/components/organisms/found-cards/frame/Shell";
import { SiteIcon } from "@/components/organisms/found-cards/SiteIcon";
import { Strip } from "@/components/organisms/found-cards/frame/Strip";
import type { CardProps } from "@/components/organisms/found-cards/view";
import { HOVER, Opener } from "./Opener";
import { ROWS, TILE, type LinksLayout } from "./size";

function usePageFromCardOrPreview({ url, page }: Link): LinkPage | undefined {
  const readByApp = useLinkPreview(page ? undefined : url);
  return page ?? (readByApp ? pageOf(readByApp) : undefined);
}

function Picture({ page, site, icon, className }: { page: LinkPage | undefined; site: string; icon: { size: number; missingSize: number; className: string }; className: string }) {
  const logo = page?.picture?.logo === true;
  return (
    <Photo src={page?.picture?.src} fit={logo ? "padded" : "cover"} className={cn(logo ? "p-0" : "bg-app", className)} fallback={<SiteIcon site={site} {...icon} />} />
  );
}

function Price({ link, className }: { link: Link; className?: string }) {
  const price = link.written?.price ?? (link.price && moneyText(link.price, activeLocale()));
  return price && <span className={cn("shrink-0 text-label font-medium tabular-nums", className)}>{price}</span>;
}

const CLAMPED = "[display:-webkit-box] overflow-hidden [overflow-wrap:anywhere] [-webkit-box-orient:vertical]";
type Lines = Pick<LinksLayout, "titleLines" | "noteLines">;

function Title({ link, page, lines }: { link: Link; page: LinkPage | undefined; lines: number }) {
  const title = link.written?.title ?? page?.title ?? siteOf(link.url);
  return <span dir="auto" title={title} style={{ WebkitLineClamp: lines }} className={cn("text-body leading-5 font-medium", lines > 1 ? CLAMPED : "truncate")}>{title}</span>;
}

function Words({ link, page, titleLines, noteLines }: Lines & { link: Link; page: LinkPage | undefined }) {
  const isNamed = Boolean(link.written ?? page?.title);
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-px">
      <Title link={link} page={page} lines={titleLines} />
      <span dir="auto" style={{ WebkitLineClamp: noteLines }} className={cn("text-label leading-[18px] text-ink-secondary", link.note && noteLines > 1 ? CLAMPED : "truncate")}>{link.note ?? (isNamed ? siteOf(link.url) : link.url)}</span>
    </span>
  );
}

function One({ link, layout }: { link: Link; layout: LinksLayout }) {
  const page = usePageFromCardOrPreview(link);
  return (
    <Opener url={link.url} className={cn("flex h-full w-full items-center gap-2.5 rounded-tile p-4", TILE_SURFACE, "bg-[color-mix(in_srgb,var(--color-ink)_3%,var(--color-card))]")}>
      <Picture page={page} site={siteOf(link.url)} icon={{ size: 24, missingSize: 20, className: "rounded-square" }} className={cn("size-10 rounded-square", HAIRLINE)} />
      <Words link={link} page={page} {...layout} />
      <Price link={link} className="pe-1.5" />
    </Opener>
  );
}

function LinkTile({ link, titleLines, noteLines }: Lines & { link: Link }) {
  const page = usePageFromCardOrPreview(link);
  const site = siteOf(link.url);
  return (
    <Opener url={link.url} className={cn("flex size-full flex-col overflow-hidden rounded-tile", BOX_SURFACE)}>
      <Picture page={page} site={site} icon={{ size: 32, missingSize: 20, className: "rounded-lg" }} className="h-[126px] w-full" />
      <span className="flex min-h-0 w-full flex-1 flex-col pb-[11px] pe-4 ps-3 pt-2.5">
        <Title link={link} page={page} lines={titleLines} />
        {noteLines > 0 && <span dir="auto" style={{ WebkitLineClamp: noteLines }} className="mt-1 [display:-webkit-box] overflow-hidden text-body text-ink-secondary [-webkit-box-orient:vertical]">{link.note}</span>}
        <span className="mt-auto flex min-w-0 items-center gap-1.5 text-label text-ink-tertiary">
          {noteLines > 0 && <SiteIcon site={site} size={16} className="rounded-full" />}
          <span dir="auto" className="min-w-0 flex-1 truncate">{site}</span>
          <Price link={link} className="text-ink" />
        </span>
      </span>
    </Opener>
  );
}

function Row({ link, layout, focused }: { link: Link; layout: LinksLayout; focused: boolean }) {
  const page = usePageFromCardOrPreview(link);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => { if (focused) row.current?.querySelector("a")?.focus(); }, [focused]);
  return (
    <li ref={row} style={{ height: layout.rowHeight }}>
      <Opener url={link.url} className={cn("flex size-full items-center gap-2.5 rounded-open-card p-2.5 ps-3", BOX_SURFACE)}>
        <Picture page={page} site={siteOf(link.url)} icon={{ size: 20, missingSize: 16, className: "rounded-square" }} className={cn("size-10 rounded-lg", HAIRLINE)} />
        <Words link={link} page={page} {...layout} />
        <Price link={link} className="min-w-9 pe-1.5 text-end" />
      </Opener>
    </li>
  );
}

function Rows({ links, layout, unfolded, unfold }: { links: Link[]; layout: LinksLayout; unfolded: boolean; unfold(): void }) {
  const [isPressed, setIsPressed] = useState(false);
  const hidden = links.slice(ROWS.folded);
  return (
    <div style={{ gap: ROWS.gap }} className="flex flex-col">
      <ul role="list" aria-label={t("cards.links.label")} style={{ gap: ROWS.gap }} className="flex flex-col">
        {(unfolded ? links : links.slice(0, ROWS.folded)).map((link, index) => <Row key={link.id} link={link} layout={layout} focused={isPressed && index === ROWS.folded} />)}
      </ul>
      {!unfolded && hidden.length > 0 && (
        <Pressable aria-expanded={false} onClick={() => { setIsPressed(true); unfold(); }} style={{ height: ROWS.more }} className={cn("relative flex w-full items-center gap-3 rounded-open-card touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-[3px] pe-[18px] ps-3.5 text-start text-label text-ink-secondary", HOVER, BOX_SURFACE)}>
          <span className="flex shrink-0">
            {hidden.slice(0, 3).map((link) => <span key={link.id} className="relative flex size-4 not-first:-ms-1.5 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--color-ink)_12%,var(--color-card))] ring-2 ring-card"><SiteIcon site={siteOf(link.url)} size={16} missingSize={10} className="rounded-full" /></span>)}
          </span>
          <span className="min-w-0 flex-1 truncate">{t(hidden.length === 1 ? "cards.links.more.one" : "cards.links.more", { count: new Intl.NumberFormat(activeLocale()).format(hidden.length) })}</span>
          <ChevronDown size={14} aria-hidden="true" className="shrink-0" />
        </Pressable>
      )}
    </div>
  );
}

export function Card({ card: { links }, layout, unfolded, unfold }: CardProps<"links", LinksLayout>) {
  return (
    <CardRoot kind="links">
      {layout.form === "one" && <div style={{ height: layout.height }}><One link={links[0]!} layout={layout} /></div>}
      {layout.form === "tiles" && (
        <Strip label={t("cards.links.label")} gap={TILE.gap} scrollStep={TILE.width + TILE.gap} arrowCentreY={layout.height / 2}>
          {links.map((link) => (
            <li key={link.id} style={{ width: TILE.width, height: layout.height }} className="shrink-0">
              <LinkTile link={link} titleLines={layout.titleLines} noteLines={layout.noteLines} />
            </li>
          ))}
        </Strip>
      )}
      {layout.form === "rows" && <Rows links={links} layout={layout} unfolded={unfolded} unfold={unfold} />}
    </CardRoot>
  );
}

export const Detail = (): ReactNode => null;

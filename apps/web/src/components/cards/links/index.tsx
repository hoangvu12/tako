import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Globe } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { cachedLinkPreview, loadLinkPreview } from "@/lib/link-preview";
import { siteIconUrl } from "@/lib/site-icon";
import { pageOf, siteOf, type Link, type LinkPage } from "../../../../../../packages/shared/cards/links";
import { moneyText } from "../../../../../../packages/shared/cards/read";
import { BOX_SURFACE, CardRoot, TILE_SURFACE } from "../frame/Shell";
import { Strip } from "../frame/Strip";
import type { CardProps } from "../view";
import { ROWS, TILE, type LinksLayout } from "./size";

const HOVER = "transition-colors duration-[120ms] ease-out hover:bg-[color-mix(in_srgb,var(--color-ink)_8%,var(--color-card))] focus-visible:bg-[color-mix(in_srgb,var(--color-ink)_8%,var(--color-card))]";
const HAIRLINE = "shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_8%,transparent)]";

/** The page as the server read it, or as this app reads it when the server sent the card before the page answered. */
function usePage({ url, page }: Link): LinkPage | undefined {
  const [late, setLate] = useState(() => (page ? undefined : cachedLinkPreview(url)));
  useEffect(() => {
    if (page) return;
    let shown = true;
    void loadLinkPreview(url).then((preview) => { if (shown) setLate(preview); });
    return () => { shown = false; };
  }, [url, page]);
  return page ?? (late ? pageOf(late) : undefined);
}

function SiteIcon({ site, size, globe, className }: { site: string; size: number; globe: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const icon = siteIconUrl(site);
  return icon && !failed
    ? <img src={icon} alt="" decoding="async" draggable={false} onError={() => setFailed(true)} style={{ width: size, height: size }} className={cn("shrink-0 bg-[#f2f2f2]", HAIRLINE, className)} />
    : <Globe size={globe} aria-hidden="true" className="shrink-0 text-ink-tertiary" />;
}

function Picture({ page, site, icon, className }: { page: LinkPage | undefined; site: string; icon: { size: number; globe: number; className: string }; className: string }) {
  const [failed, setFailed] = useState<string>();
  const picture = page?.picture && page.picture.src !== failed ? page.picture : undefined;
  return (
    <span className={cn("relative flex shrink-0 items-center justify-center overflow-hidden", picture?.logo ? "bg-white" : "bg-app", className)}>
      {picture
        ? <img src={picture.src} alt="" decoding="async" draggable={false} onError={() => setFailed(picture.src)} className={cn("size-full", picture.logo ? "object-contain" : "object-cover")} />
        : <SiteIcon site={site} {...icon} />}
    </span>
  );
}

function Opener({ link, className, children }: { link: Link; className: string; children: ReactNode }) {
  return (
    <a href={link.url} target="_blank" rel="noreferrer noopener" onClick={(event) => { event.preventDefault(); void openExternalLink(link.url); }} className={cn("cursor-pointer text-start outline-none", HOVER, className)}>
      {children}
    </a>
  );
}

function Price({ link, className }: { link: Link; className?: string }) {
  return link.price && <span className={cn("shrink-0 text-[13px] font-medium leading-[18px] tabular-nums", className)}>{moneyText(link.price, activeLocale())}</span>;
}

function Words({ link, page }: { link: Link; page: LinkPage | undefined }) {
  const site = siteOf(link.url);
  const title = page?.title ?? site;
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-px">
      <span dir="auto" title={title} className="truncate text-[14px] font-medium leading-5">{title}</span>
      <span dir="auto" className="truncate text-[13px] leading-[18px] text-ink-secondary">{page?.title ? site : link.url}</span>
    </span>
  );
}

function One({ link }: { link: Link }) {
  const page = usePage(link);
  return (
    <Opener link={link} className={cn("flex h-[72px] w-full items-center gap-2.5 rounded-[22px] p-4", TILE_SURFACE, "bg-[color-mix(in_srgb,var(--color-ink)_3%,var(--color-card))]")}>
      <Picture page={page} site={siteOf(link.url)} icon={{ size: 24, globe: 20, className: "rounded-[6px]" }} className={cn("size-10 rounded-[6px]", HAIRLINE)} />
      <Words link={link} page={page} />
      <Price link={link} className="pe-1.5" />
    </Opener>
  );
}

function LinkTile({ link, noteLines }: { link: Link; noteLines: number }) {
  const page = usePage(link);
  const site = siteOf(link.url);
  const title = page?.title ?? site;
  return (
    <Opener link={link} className={cn("flex size-full flex-col overflow-hidden rounded-[20px]", BOX_SURFACE)}>
      <Picture page={page} site={site} icon={{ size: 32, globe: 20, className: "rounded-[8px]" }} className="h-[126px] w-full" />
      <span className="flex min-h-0 w-full flex-1 flex-col pb-[11px] pe-4 ps-3 pt-2.5">
        <span dir="auto" title={title} className="truncate text-[14px] font-medium leading-5">{title}</span>
        {noteLines > 0 && <span dir="auto" style={{ WebkitLineClamp: noteLines }} className="mt-1 [display:-webkit-box] overflow-hidden text-[14px] leading-5 text-ink-secondary [-webkit-box-orient:vertical]">{link.note}</span>}
        <span className="mt-auto flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px] text-ink-tertiary">
          {noteLines > 0 && <SiteIcon site={site} size={16} globe={16} className="rounded-full" />}
          <span dir="auto" className="min-w-0 flex-1 truncate">{site}</span>
          <Price link={link} className="text-ink" />
        </span>
      </span>
    </Opener>
  );
}

function Row({ link, focused }: { link: Link; focused: boolean }) {
  const page = usePage(link);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => { if (focused) row.current?.querySelector("a")?.focus(); }, [focused]);
  return (
    <li ref={row}>
      <Opener link={link} className={cn("flex h-16 w-full items-center gap-2.5 rounded-[24px] p-2.5 ps-3", BOX_SURFACE)}>
        <Picture page={page} site={siteOf(link.url)} icon={{ size: 20, globe: 16, className: "rounded-[5px]" }} className={cn("size-10 rounded-[8px]", HAIRLINE)} />
        <Words link={link} page={page} />
        <Price link={link} className="min-w-9 pe-1.5 text-end" />
      </Opener>
    </li>
  );
}

function Rows({ links, unfolded, unfold }: { links: Link[]; unfolded: boolean; unfold(): void }) {
  const hidden = links.slice(ROWS.folded);
  return (
    <div style={{ gap: ROWS.gap }} className="flex flex-col">
      <ul role="list" aria-label={t("cards.links.label")} style={{ gap: ROWS.gap }} className="flex flex-col">
        {(unfolded ? links : links.slice(0, ROWS.folded)).map((link, index) => <Row key={link.id} link={link} focused={unfolded && index === ROWS.folded} />)}
      </ul>
      {!unfolded && (
        <button type="button" aria-expanded={false} onClick={unfold} style={{ height: ROWS.more }} className={cn("relative flex w-full cursor-pointer items-center gap-3 rounded-[24px] touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-[3px] pe-[18px] ps-3.5 text-start text-[13px] leading-[18px] text-ink-secondary outline-none", HOVER, BOX_SURFACE)}>
          <span className="flex shrink-0 [&>*+*]:-ms-1.5">
            {hidden.slice(0, 3).map((link) => <span key={link.id} className="relative flex size-4 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--color-ink)_12%,var(--color-card))] ring-2 ring-card"><SiteIcon site={siteOf(link.url)} size={16} globe={10} className="rounded-full" /></span>)}
          </span>
          <span className="min-w-0 flex-1 truncate">{t("cards.links.more", { count: new Intl.NumberFormat(activeLocale()).format(hidden.length) })}</span>
          <ChevronDown size={14} aria-hidden="true" className="shrink-0" />
        </button>
      )}
    </div>
  );
}

export function Card({ card: { links }, layout, unfolded, unfold }: CardProps<"links", LinksLayout>) {
  return (
    <CardRoot kind="links">
      {layout.form === "one" && <One link={links[0]!} />}
      {layout.form === "tiles" && (
        <Strip label={t("cards.links.label")} scrollStep={TILE.width + TILE.gap} arrowCentreY={layout.height / 2}>
          {links.map((link) => (
            <li key={link.id} style={{ width: TILE.width, height: layout.height }} className="shrink-0 [&:not(:last-child)]:-me-0.5">
              <LinkTile link={link} noteLines={layout.noteLines} />
            </li>
          ))}
        </Strip>
      )}
      {layout.form === "rows" && <Rows links={links} unfolded={unfolded} unfold={unfold} />}
    </CardRoot>
  );
}

export const Detail = (): ReactNode => null;

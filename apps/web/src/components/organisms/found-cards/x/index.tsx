import { useState, type CSSProperties, type ReactNode } from "react";
import { Calendar, ChartNoAxesColumn, Check, ChevronRight, CircleCheck, Copy, Ellipsis, ExternalLink, Heart, ImageOff, MapPin, MessageSquare, Repeat, type GlyphIcon } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { copyText, useCopyFeedback } from "@/lib/copy-text";
import { activeLocale, t } from "@/lib/i18n";
import type { XLinkBox, XPerson, XPhoto, XPost, XPostCounts, XProfile, XQuotedPost, XVerified } from "../../../../../../../packages/shared/cards/x";
import { SidebarPopoverMenu } from "@/components/molecules/SidebarPopoverMenu";
import { Photo } from "@/components/organisms/found-cards/frame/Photo";
import { Box, CardRoot } from "@/components/organisms/found-cards/frame/Shell";
import type { CardProps } from "@/components/organisms/found-cards/view";
import { FACE_BELOW_BANNER, GAP, INNER_PAD, PAD, PHOTO_GAP, textParts, type LinkBoxLayout, type QuotedLayout, type XLayout } from "./size";

const PICTURE = { decoding: "async", referrerPolicy: "no-referrer", draggable: false } as const;
const EDGE = "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-[inset_0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_12%,transparent)]";
const PRESSED = "pointer-events-auto cursor-pointer outline-none transition-colors duration-[120ms]";
const INSIDE_BOX = cn(PRESSED, EDGE, "relative flex w-full min-w-0 flex-col overflow-hidden rounded-[16px] text-start hover:bg-ink/[0.06] focus-visible:bg-ink/[0.06]");
const VERIFIED_COLOURS: Record<XVerified, string> = { blue: "#1d9bf0", business: "#e2b719", government: "#829aab" };
const DAY = 86_400_000;

const open = (url: string) => void openExternalLink(url);
const short = (count: number): string => new Intl.NumberFormat(activeLocale(), { notation: "compact", maximumFractionDigits: 1 }).format(count);
const span = (count: number, unit: "minute" | "hour" | "day"): string => new Intl.NumberFormat(activeLocale(), { style: "unit", unit, unitDisplay: "narrow" }).format(count);

function dayText(at: number, now: number, timeZone?: "UTC"): string {
  const sameYear = new Date(at).getUTCFullYear() === new Date(now).getUTCFullYear();
  return new Date(at).toLocaleDateString(activeLocale(), { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone });
}

export function ageText(postedAt: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - postedAt) / 60_000);
  if (minutes < 1) return t("cards.x.now");
  if (minutes < 60) return span(minutes, "minute");
  if (minutes < 24 * 60) return span(Math.floor(minutes / 60), "hour");
  return now - postedAt < 7 * DAY ? span(Math.floor(minutes / (24 * 60)), "day") : dayText(postedAt, now);
}

function whenText({ postedAt, postedOn }: Pick<XPost, "postedAt" | "postedOn">): string | undefined {
  if (postedAt !== undefined) return ageText(postedAt, Date.now());
  return postedOn === undefined ? undefined : dayText(Date.parse(postedOn), Date.now(), "UTC");
}

function Face({ person: { face, name }, size, className, style }: { person: XPerson; size: number; className?: string; style?: CSSProperties }) {
  const [failed, setFailed] = useState(false);
  return (
    <span style={{ width: size, height: size, fontSize: size * 0.4, ...style }} className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--color-ink)_8%,var(--color-card))] font-semibold text-ink-secondary", className)}>
      {face && !failed
        ? <img {...PICTURE} src={face} alt="" onError={() => setFailed(true)} className="size-full object-cover" />
        : <span aria-hidden="true">{Array.from(name)[0]?.toUpperCase()}</span>}
    </span>
  );
}

function VerifiedMark({ verified, size }: { verified?: XVerified; size: number }) {
  return verified && <CircleCheck size={size} fill="currentColor" role="img" aria-label={t("cards.x.verified")} style={{ color: VERIFIED_COLOURS[verified] }} className="shrink-0" />;
}

function More({ url, className, iconSize }: { url: string; className: string; iconSize: number }) {
  return (
    <SidebarPopoverMenu ariaLabel={t("chat.more")} placement="below" align="end" triggerClassName={cn(PRESSED, "relative flex shrink-0 items-center justify-center rounded-full touch:after:absolute touch:after:-inset-3", className)}
      items={[
        { key: "open", label: t("cards.x.openOnX"), icon: <ExternalLink size={16} />, onSelect: () => open(url) },
        { key: "copy", label: t("cards.x.copyLink"), icon: <Copy size={16} />, onSelect: () => void copyText(url) },
      ]}
      renderTrigger={() => <Ellipsis size={iconSize} aria-hidden="true" />} />
  );
}

function FailedPhoto({ alt }: { alt?: string }) {
  return (
    <span className="flex min-h-0 min-w-0 items-start gap-1.5 overflow-hidden text-[13px] leading-[18px] text-ink-secondary">
      <ImageOff size={16} role="img" aria-label={t("cards.x.photoFailed")} className="mt-px shrink-0 text-ink-tertiary" />
      {alt && <span dir="auto" className="line-clamp-4 min-w-0">{alt}</span>}
    </span>
  );
}

function PostPhoto({ photo: { url, alt } }: { photo: XPhoto }) {
  const [failed, setFailed] = useState(false);
  return failed ? <FailedPhoto alt={alt} /> : <img {...PICTURE} src={url} alt={alt ?? ""} onError={() => setFailed(true)} className="size-full min-h-0 min-w-0 object-cover" />;
}

function Photos({ photos, height }: { photos: XPhoto[]; height: number }) {
  return (
    <span style={{ height, gap: PHOTO_GAP }} className={cn(EDGE, "relative grid w-full shrink-0 overflow-hidden rounded-[16px]", photos.length > 1 && "grid-cols-2", photos.length > 2 && "grid-rows-2")}>
      {photos.map((photo) => <PostPhoto key={photo.url} photo={photo} />)}
    </span>
  );
}

function Quoted({ quoted, layout }: { quoted: XQuotedPost; layout: QuotedLayout }) {
  const { author, text, photos, url } = quoted;
  const when = whenText(quoted);
  return (
    <button type="button" onClick={() => open(url)} style={{ height: layout.height, padding: INNER_PAD }} className={cn(INSIDE_BOX, "gap-2")}>
      <span className="flex h-5 w-full min-w-0 items-center gap-1.5 text-[14px] leading-5">
        <Face person={author} size={20} />
        <span dir="auto" className="min-w-0 shrink truncate font-semibold">{author.name}</span>
        <VerifiedMark verified={author.verified} size={14} />
        <span className="min-w-0 shrink-[2] truncate text-ink-secondary">@{author.handle}</span>
        {when && <span className="shrink-0 text-ink-secondary">· {when}</span>}
      </span>
      {text && <span dir="auto" style={{ height: layout.textHeight }} className="line-clamp-6 w-full whitespace-pre-wrap text-[13px] leading-[18px] [overflow-wrap:anywhere]">{text}</span>}
      {photos && <Photos photos={photos} height={layout.photosHeight} />}
    </button>
  );
}

function LinkBox({ linkBox: { url, site, title, picture }, layout }: { linkBox: XLinkBox; layout: LinkBoxLayout }) {
  return (
    <button type="button" onClick={() => open(url)} style={{ height: layout.height }} className={INSIDE_BOX}>
      {picture && <Photo src={picture} fit="cover" style={{ height: layout.picture }} className="w-full" />}
      <span style={{ padding: INNER_PAD }} className="flex w-full min-w-0 flex-col gap-1.5 text-[13px] leading-[18px]">
        <span className="truncate text-ink-secondary">{site}</span>
        <span dir="auto" className="line-clamp-2 font-semibold [overflow-wrap:anywhere]">{title}</span>
      </span>
    </button>
  );
}

function PostText({ text, height }: { text: string; height: number }) {
  return (
    <p dir="auto" style={{ height }} className="whitespace-pre-wrap text-[14px] leading-5 [overflow-wrap:anywhere]">
      {textParts(text).map(({ shown, url }, index) => url
        ? <a key={index} href={url} onClick={(event) => { event.preventDefault(); open(url); }} className={cn(PRESSED, "text-accent-text hover:underline focus-visible:underline")}>{shown}</a>
        : shown)}
    </p>
  );
}

const COUNTS: [keyof XPostCounts, GlyphIcon, (count: string) => string][] = [
  ["replies", MessageSquare, (count) => t("cards.x.replies", { count })],
  ["reposts", Repeat, (count) => t("cards.x.reposts", { count })],
  ["likes", Heart, (count) => t("cards.x.likes", { count })],
  ["views", ChartNoAxesColumn, (count) => t("cards.x.views", { count })],
];

function CopyLink({ url }: { url: string }) {
  const { state, copy } = useCopyFeedback(url);
  const label = state === "copied" ? t("code.copiedTitle") : state === "failed" ? t("common.copyFailed") : t("cards.x.copyLink");
  return (
    <button type="button" onClick={copy} aria-label={label} title={label} className={cn(PRESSED, "relative ms-[42px] hidden size-5 shrink-0 items-center justify-center rounded-[6px] @[240px]:flex hover:text-ink focus-visible:text-ink touch:after:absolute touch:after:-inset-3")}>
      {state === "copied" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      {state !== "idle" && <span role="status" className="sr-only">{label}</span>}
    </button>
  );
}

function CountsRow({ counts, url }: { counts?: XPostCounts; url: string }) {
  return (
    <div className="flex h-5 items-center text-ink-secondary">
      <div className="flex min-w-0 flex-1 items-center">
        {COUNTS.map(([name, Icon, spoken]) => {
          const count = counts?.[name];
          return count !== undefined && (
            <span key={name} role="img" aria-label={spoken(short(count))} className={cn("flex min-w-0 flex-1 items-center gap-1 text-[13px] leading-[18px] tabular-nums", name === "views" && "hidden @[300px]:flex")}>
              <Icon size={14} aria-hidden="true" />{short(count)}
            </span>
          );
        })}
      </div>
      <CopyLink url={url} />
    </div>
  );
}

function PostCard({ post, layout }: { post: XPost; layout: XLayout }) {
  const { author, url, text, photos, quoted, linkBox, counts } = post;
  const when = whenText(post);
  return (
    <Box className="@container relative h-full transition-colors duration-[120ms] has-[[data-post-opener]:hover]:bg-[color-mix(in_srgb,var(--color-ink)_4%,var(--color-card))] has-[[data-post-opener]:focus-visible]:bg-[color-mix(in_srgb,var(--color-ink)_4%,var(--color-card))]">
      <button type="button" data-post-opener="" aria-label={t("cards.x.openPost", { name: author.name })} onClick={() => open(url)} className="absolute inset-0 cursor-pointer outline-none" />
      <div style={{ padding: PAD, gap: GAP }} className="pointer-events-none relative flex flex-col">
        <div className="flex h-10 items-center gap-2">
          <Face person={author} size={40} />
          <div className="flex min-w-0 flex-1 flex-col text-[14px] leading-5">
            <span className="flex min-w-0 items-center gap-0.5">
              <span dir="auto" className="truncate font-semibold">{author.name}</span>
              <VerifiedMark verified={author.verified} size={16} />
            </span>
            <span className="flex min-w-0 gap-1 text-ink-secondary">
              <span className="min-w-0 shrink-[999] truncate">@{author.handle}</span>
              {when && <span className="min-w-0 truncate">· {when}</span>}
            </span>
          </div>
          <More url={url} iconSize={14} className="size-5 self-start text-ink-secondary hover:text-ink" />
        </div>
        {text && <PostText text={text} height={layout.textHeight} />}
        {photos && <Photos photos={photos} height={layout.photosHeight} />}
        {quoted && layout.quoted && <Quoted quoted={quoted} layout={layout.quoted} />}
        {linkBox && layout.linkBox && <LinkBox linkBox={linkBox} layout={layout.linkBox} />}
        <CountsRow counts={counts} url={url} />
      </div>
    </Box>
  );
}

function ProfileLine({ children }: { children: ReactNode }) {
  return <div className="flex h-[18px] min-w-0 items-center text-[13px] leading-[18px] text-ink-secondary">{children}</div>;
}

const COUNT_PLACE = "\u0000";

function Following({ count, words }: { count?: number; words: string }) {
  const [before, after] = words.split(COUNT_PLACE);
  return count !== undefined && <span className="shrink-0 whitespace-nowrap">{before}<b className="font-semibold text-ink">{short(count)}</b>{after}</span>;
}

function ProfileCard({ profile, layout }: { profile: XProfile; layout: XLayout }) {
  const { person, url, banner, bio, place, joinedAt, counts } = profile;
  const [bannerFailed, setBannerFailed] = useState(false);
  const joined = joinedAt === undefined ? undefined : t("cards.x.joined", { date: new Date(joinedAt).toLocaleDateString(activeLocale(), { month: "long", year: "numeric" }) });
  return (
    <Box className="relative h-full">
      <div style={{ height: layout.bannerHeight }} className="bg-[color-mix(in_srgb,var(--color-ink)_8%,var(--color-card))]">
        {banner && !bannerFailed && <img {...PICTURE} src={banner} alt="" onError={() => setBannerFailed(true)} className="size-full object-cover" />}
      </div>
      <span className="absolute end-3 top-3"><More url={url} iconSize={16} className="size-7 bg-black/55 text-white hover:bg-black/80 focus-visible:bg-black/80" /></span>
      <Face person={person} size={56} style={{ top: layout.bannerHeight - FACE_BELOW_BANNER + 4 }} className="absolute start-4 shadow-[0_0_0_4px_var(--color-card)]" />
      <div style={{ marginTop: FACE_BELOW_BANNER, gap: GAP }} className="flex flex-col px-4 pb-1.5 pt-3">
        <div>
          <h3 className="flex min-w-0 items-center gap-0.5">
            <span dir="auto" className="truncate text-[22px] font-semibold leading-7 tracking-[-0.012em]">{person.name}</span>
            <VerifiedMark verified={person.verified} size={18} />
          </h3>
          <p className="truncate text-[14px] leading-5 text-ink-secondary">@{person.handle}</p>
        </div>
        {bio && <PostText text={bio} height={layout.textHeight} />}
        {(place !== undefined || joined !== undefined) && (
          <ProfileLine>
            {place !== undefined && <span className="me-3 flex min-w-0 items-center gap-1"><MapPin size={14} aria-hidden="true" className="shrink-0" /><span dir="auto" className="truncate">{place}</span></span>}
            {joined !== undefined && (
              <button type="button" onClick={() => open(`${url}/about`)} className={cn(PRESSED, "-my-[3px] flex h-6 shrink-0 items-center gap-1 rounded-[4px] hover:text-ink focus-visible:text-ink")}>
                <Calendar size={14} aria-hidden="true" />{joined}<ChevronRight size={14} aria-hidden="true" />
              </button>
            )}
          </ProfileLine>
        )}
        {counts && <ProfileLine><span className="flex gap-4"><Following count={counts.following} words={t("cards.x.following", { count: COUNT_PLACE })} /><Following count={counts.followers} words={t("cards.x.followers", { count: COUNT_PLACE })} /></span></ProfileLine>}
      </div>
      <div className="flex gap-2 px-4 pb-4 pt-2.5">
        <button type="button" onClick={() => open(url)} className="ui-button ui-button-pill ui-button-lg min-w-0 flex-1 whitespace-nowrap font-medium"><span className="truncate">{t("cards.x.goToProfile")}</span></button>
        <button type="button" onClick={() => open(`https://x.com/intent/follow?screen_name=${person.handle}`)} className="ui-button ui-button-primary ui-button-pill ui-button-lg min-w-0 flex-1 whitespace-nowrap font-medium"><span className="truncate">{t("cards.x.follow")}</span></button>
      </div>
    </Box>
  );
}

export function Card({ card, layout }: CardProps<"x", XLayout>) {
  return (
    <CardRoot kind="x" className="h-full">
      <div style={{ fontFamily: layout.fontFamily }} className="h-full">
        {"post" in card ? <PostCard post={card.post} layout={layout} /> : <ProfileCard profile={card.profile} layout={layout} />}
      </div>
    </CardRoot>
  );
}

export const Detail = () => null;

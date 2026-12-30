import { useRef, useState } from "react";

import { FileKindIcon } from "@/components/atoms/icons/FileKindIcon";
import { SiteIcon } from "@/components/organisms/found-cards/SiteIcon";
import { FileText, Folder, ImageOff, Play, Table2 } from "@/icons";
import { cn } from "@/lib/cn";
import type { LoadedPreview } from "@/state/server-data/link-previews";
import { siteOf } from "../../../../../../packages/shared/cards/card";
import type { SentThing } from "../../../../../../packages/shared/sent-things";
import { useIsNear } from "./use-link-page";

const EDGE = "shadow-[inset_0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_12%,transparent)]";
const FIRST_FRAME = "#t=0.1";

const lengthOf = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

function Glyph({ thing, isFolder }: { thing: SentThing; isFolder?: boolean }) {
  if (isFolder) return <Folder size={18} strokeWidth={1.6} />;
  if (thing.kind === "file" || thing.kind === "video") return <FileKindIcon name={thing.name} />;
  if (thing.kind === "link") return <SiteIcon site={siteOf(thing.url)} size={20} className="rounded-square" />;
  if (thing.kind === "picture" || thing.kind === "written-picture") return <ImageOff size={18} strokeWidth={1.6} />;
  return thing.kind === "document" && thing.document.kind === "sheet" ? <Table2 size={18} strokeWidth={1.6} /> : <FileText size={18} strokeWidth={1.6} />;
}

function FirstFrame({ stored, onLength }: { stored: string; onLength?: (length: string) => void }) {
  const film = useRef<HTMLVideoElement>(null);
  const isNear = useIsNear(film);
  return (
    <video ref={film} src={isNear ? `/api/attachments/${encodeURIComponent(stored)}${FIRST_FRAME}` : undefined} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true"
      onLoadedMetadata={({ currentTarget: { duration } }) => { if (Number.isFinite(duration)) onLength?.(lengthOf(duration)); }} className="size-full object-cover" />
  );
}

function Picture({ src, onError, className }: { src: string; onError: () => void; className: string }) {
  const picture = useRef<HTMLImageElement>(null), isNear = useIsNear(picture);
  return <img ref={picture} src={isNear ? src : undefined} alt="" decoding="async" draggable={false} onError={onError} className={cn("size-full", className)} />;
}

export function ThingFace({ thing, page, pictureSrc, isFolder, className, onLength }: { thing: SentThing; page?: LoadedPreview; pictureSrc?: string; isFolder?: boolean; className?: string; onLength?: (length: string) => void }) {
  const [hasFailed, setFailed] = useState(false);
  const src = page?.image?.src ?? pictureSrc, isLogo = page?.image?.logo === true, box = cn("relative flex shrink-0 items-center justify-center overflow-hidden bg-fill text-ink-secondary", className);
  if (src && !hasFailed) return <span className={box}><Picture src={src} onError={() => setFailed(true)} className={isLogo ? "object-contain p-1.5" : "object-cover"} /></span>;
  if (thing.kind === "video" && thing.stored) return <span className={box}><FirstFrame stored={thing.stored} onLength={onLength} /></span>;
  return <span className={cn(box, EDGE)}><Glyph thing={thing} isFolder={isFolder} /></span>;
}

export function PlaySign() {
  return <span className="absolute inset-0 flex items-center justify-center bg-black/25 text-white"><Play size={14} fill="currentColor" /></span>;
}

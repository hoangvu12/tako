import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { Rating } from "../../../../../../../packages/shared/cards/card";
import type { GlyphIcon } from "@/icons";
import { Photo } from "@/components/organisms/found-cards/frame/Photo";
import { TILE_SURFACE } from "@/components/organisms/found-cards/frame/Shell";
import { RatingPill } from "./facts";
import { PHOTO_ROWS } from "./photo-rows";

export function PhotoRows({ label, children }: { label: string; children: ReactNode }) {
  return <ul role="list" aria-label={label} style={{ padding: PHOTO_ROWS.edge }} className={cn("w-full rounded-[22px]", TILE_SURFACE)}>{children}</ul>;
}

export function PhotoRow({ onOpen, photo, missing, rating, name, children }: { onOpen: () => void; photo?: string; missing: GlyphIcon; rating?: Rating; name: string; children: ReactNode }) {
  return (
    <li>
      <button type="button" onClick={onOpen} style={{ minHeight: PHOTO_ROWS.row }}
        className="flex w-full min-w-0 cursor-pointer items-center gap-3.5 rounded-[16px] px-2.5 text-start outline-none transition-colors duration-[120ms] hover:bg-ink/[0.08] focus-visible:bg-ink/[0.08]">
        <span className="relative size-[76px] shrink-0">
          <Photo src={photo} fit="cover" missing={missing} className="size-full rounded-[12px]" />
          <RatingPill rating={rating} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-3">
          <span dir="auto" title={name} className="truncate text-[14px] font-medium leading-5">{name}</span>
          {children}
        </span>
      </button>
    </li>
  );
}

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { Rating } from "../../../../../../../packages/shared/cards/card";
import type { GlyphIcon } from "@/icons";
import { Pressable } from "@/components/atoms/Pressable";
import { Photo } from "@/components/organisms/found-cards/frame/Photo";
import { TILE_SURFACE } from "@/components/organisms/found-cards/frame/Shell";
import { RatingPill } from "./facts";
import { PHOTO_ROWS } from "./photo-rows";

export function PhotoRows({ label, children }: { label: string; children: ReactNode }) {
  return <ul role="list" aria-label={label} style={{ padding: PHOTO_ROWS.edge }} className={cn("w-full rounded-tile", TILE_SURFACE)}>{children}</ul>;
}

export function PhotoRow({ onOpen, photo, missing: Missing, rating, name, children }: { onOpen: () => void; photo?: string; missing: GlyphIcon; rating?: Rating; name: string; children: ReactNode }) {
  return (
    <li>
      <Pressable onClick={onOpen} style={{ minHeight: PHOTO_ROWS.row }} className="flex w-full min-w-0 items-center gap-3.5 rounded-menu px-2.5 text-start transition-colors duration-fast hover:bg-fill">
        <span className="relative size-[76px] shrink-0">
          <Photo src={photo} fit="cover" missing={Missing} fallback={rating && <Missing size={18} aria-hidden="true" className="-translate-y-2 text-ink-tertiary" />} className="size-full rounded-[12px]" />
          <RatingPill rating={rating} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-3">
          <span dir="auto" title={name} className="truncate text-body font-medium">{name}</span>
          {children}
        </span>
      </Pressable>
    </li>
  );
}

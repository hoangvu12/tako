import type { ReactNode } from "react";
import { ChevronRight } from "@/icons";
import { Box } from "../frame/Shell";

export const ITEM_ROW = { height: 120, photo: 120, narrowPhoto: 80, narrowUnder: 400 };

export const itemRowPhoto = (width: number): number => width < ITEM_ROW.narrowUnder ? ITEM_ROW.narrowPhoto : ITEM_ROW.photo;

export function ItemRow({ onOpen, photo, title, price, line, status }: { onOpen: () => void; photo: ReactNode; title: string; price?: ReactNode; line?: string; status?: string }) {
  return (
    <Box>
      <button type="button" onClick={onOpen} style={{ height: ITEM_ROW.height }}
        className="flex w-full min-w-0 cursor-pointer items-center gap-4 pe-4 text-start outline-none transition-colors duration-[120ms] hover:bg-ink/[0.08] focus-visible:bg-ink/[0.08]">
        {photo}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span dir="auto" title={title} className="truncate text-[14px] font-medium leading-5">{title}</span>
          {price && <span dir="auto" className="line-clamp-2 text-[14px] leading-5 text-ink-secondary">{price}</span>}
          {line && <span dir="auto" title={line} className="truncate text-[13px] leading-[18px] text-ink-secondary">{line}</span>}
          {status && <span dir="auto" className="truncate text-[13px] leading-[18px] text-ink-tertiary">{status}</span>}
        </span>
        <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
      </button>
    </Box>
  );
}

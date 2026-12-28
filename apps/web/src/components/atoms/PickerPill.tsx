import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/atoms/icons/Icon";
import { BusyButton, type BusyButtonProps } from "./BusyButton";
import { Spinner } from "./Spinner";

export function PickerPill({ value, level, mark, end, className, ...button }: BusyButtonProps & { value: string; level?: string; mark?: ReactNode; end?: ReactNode }) {
  return (
    <BusyButton
      {...button}
      className={cn(
        "tako-press group relative inline-flex h-7 min-w-0 max-w-[240px] shrink-0 items-center gap-1.5 rounded-full bg-fill pe-2 text-label text-ink not-forced-colors:outline-none ready:hover:bg-fill-hover aria-expanded:bg-fill-hover off:text-ink-off touch:h-9 max-sm:text-lead forced-colors:border",
        "touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-1 touch:before:content-['']",
        mark ? "ps-2" : "ps-3", className,
      )}
    >
      {(busy) => (
        <>
          {mark && <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center">{mark}</span>}
          <span className="flex min-w-0 flex-1">
            <span title={button.title ? undefined : value} className="min-w-0 truncate">{value}</span>
            {level && <span className="shrink-0 whitespace-pre text-ink-secondary">{level}</span>}
          </span>
          {end}
          {busy ? <Spinner size="note" /> : <Icon name="chevron-down" size={10} className="shrink-0 text-ink-secondary transition-[rotate] duration-150 ease-out group-aria-expanded:rotate-180 motion-reduce:transition-none" />}
        </>
      )}
    </BusyButton>
  );
}

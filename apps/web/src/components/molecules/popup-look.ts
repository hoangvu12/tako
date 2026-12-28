import { cn } from "@/lib/cn";

export const LIST = "flex min-h-0 flex-col gap-0.5 overflow-y-auto overscroll-contain p-1.5";
export const SHEET = `tako-popup w-max ${LIST}`;

export const HEADING = "shrink-0 px-2 pt-2 pb-1 text-small font-medium text-ink-secondary";

export const popupRow = (dense: boolean) => cn(
  "flex w-full shrink-0 cursor-default select-none items-center gap-2 rounded-field px-2 text-start text-ink outline-none touch:min-h-10",
  "data-highlighted:bg-menu-hover data-open:bg-menu-hover active:bg-menu-active data-disabled:active:bg-transparent",
  dense ? "min-h-[30px] py-1 text-label" : "min-h-8 py-1.5 text-body tracking-[0.01em]",
);

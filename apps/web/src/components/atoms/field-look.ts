import { cn } from "@/lib/cn";

export const FIELD_IN_A_DRAWER = "drawer:h-12 drawer:px-(--field-x,16px)";

const SIZES = {
  row: "h-7 px-2.5 text-label touch:h-9",
  window: `h-8 px-2.5 text-label touch:h-11 ${FIELD_IN_A_DRAWER}`,
  card: "h-10 px-3 text-body touch:h-11",
  page: "h-11 px-4 text-lead touch:h-12",
} as const;

export type FieldSize = keyof typeof SIZES;

export interface FieldLook {
  size?: FieldSize;
  wrong?: boolean;
}

export const FIELD_WORDS = "min-w-0 text-ellipsis text-ink not-forced-colors:outline-none placeholder:text-ink-tertiary phone-typing:text-base [&::-webkit-search-cancel-button]:hidden";

export function fieldBox({ wrong }: Pick<FieldLook, "wrong">): string {
  return cn("w-full min-w-0 rounded-field drawer:rounded-[12px] forced-colors:border", wrong ? "bg-danger-wash" : "bg-field");
}

export const fieldSize = (size: FieldSize): string => SIZES[size];

export const BESIDE_A_FIELD = "px-(--field-words-x,10px) drawer:px-(--field-words-x,var(--field-x,16px))";

export const FIELD_LABEL = `${BESIDE_A_FIELD} text-label tracking-[0.015em] text-ink-secondary drawer:text-body drawer:font-medium drawer:tracking-normal`;

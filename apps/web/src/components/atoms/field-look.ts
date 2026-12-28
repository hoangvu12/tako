import { cn } from "@/lib/cn";

const SIZES = {
  row: "h-7 px-2.5 text-label touch:h-9",
  window: "h-8 px-2.5 text-label touch:h-11",
  card: "h-10 px-3 text-body touch:h-11",
  page: "h-11 px-4 text-lead touch:h-12",
} as const;

export type FieldSize = keyof typeof SIZES;

export interface FieldLook {
  size?: FieldSize;
  wrong?: boolean;
}

export const FIELD_WORDS = "min-w-0 text-ink not-forced-colors:outline-none placeholder:text-ink-tertiary phone-typing:text-base [&::-webkit-search-cancel-button]:hidden";

export function fieldBox({ wrong }: Pick<FieldLook, "wrong">): string {
  return cn("w-full min-w-0 rounded-field forced-colors:border", wrong ? "bg-danger-wash" : "bg-field");
}

export const fieldSize = (size: FieldSize): string => SIZES[size];

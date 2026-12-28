export const BAR_SIZES = { thin: "h-1", list: "h-1.5" } as const;

export const BAR_TONES = {
  plain: "bg-accent-border",
  warning: "bg-warning",
  danger: "bg-danger",
  success: "bg-success",
} as const;

export const BAR = "block w-full overflow-hidden rounded-full bg-fill forced-colors:border";
export const BAR_FILL = "block h-full rounded-full transition-[width] duration-slow ease-enter forced-colors:bg-[Highlight] motion-reduce:transition-none";

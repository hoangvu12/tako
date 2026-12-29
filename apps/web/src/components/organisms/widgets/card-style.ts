export const ALIGN: Record<string, string> = { start: "items-start", center: "items-center", end: "items-end", baseline: "items-baseline", stretch: "items-stretch" };
export const JUSTIFY: Record<string, string> = {
  start: "justify-start", center: "justify-center", end: "justify-end", between: "justify-between", around: "justify-around", evenly: "justify-evenly", stretch: "justify-stretch",
};
export const TEXT_SIZE: Record<string, readonly [string, number]> = {
  xs: ["text-small", 16], sm: ["text-label", 18], md: ["text-body", 20], lg: ["text-[16px] leading-[22px]", 22], xl: ["text-[18px] leading-[26px]", 26],
};
export const TITLE_SIZE: Record<string, readonly [string, number]> = {
  sm: ["text-lead tracking-[-0.01em]", 22], md: ["text-title leading-6 tracking-[-0.01em]", 24], lg: ["text-[20px] leading-7 tracking-[-0.01em]", 28],
  xl: ["text-[24px] leading-8 tracking-[-0.02em]", 32], "2xl": ["text-[28px] leading-9 tracking-[-0.02em]", 36], "3xl": ["text-[32px] leading-10 tracking-[-0.02em]", 40],
  "4xl": ["text-[40px] leading-11 tracking-[-0.02em]", 44], "5xl": ["text-[48px] leading-13 tracking-[-0.02em]", 52],
};
export const CAPTION_SIZE: Record<string, readonly [string, number]> = { sm: ["text-small", 16], md: ["text-label", 18], lg: ["text-body", 20] };
export const MARKDOWN = "min-w-0 text-body [&_.chat-md]:leading-[21px]! text-ink";
export const BADGE_INK: Record<string, string> = {
  secondary: "text-ink-secondary",
  success: "text-[color:color-mix(in_srgb,var(--color-success)_70%,var(--color-ink))]",
  danger: "text-[color:color-mix(in_srgb,var(--color-danger)_70%,var(--color-ink))]",
  warning: "text-[color:color-mix(in_srgb,var(--color-warning)_70%,var(--color-ink))]",
  info: "text-accent-text",
  discovery: "text-[color:color-mix(in_srgb,var(--identity-purple,var(--color-accent))_58%,var(--color-ink))]",
};
export const BADGE_DOT: Record<string, string> = {
  secondary: "bg-ink-tertiary", success: "bg-success", danger: "bg-danger", warning: "bg-warning", info: "bg-accent", discovery: "bg-[color:var(--identity-purple,var(--color-accent))]",
};
export const BADGE_SOLID: Record<string, string> = {
  secondary: "bg-ink text-app", success: "bg-success", danger: "bg-danger text-danger-ink", warning: "bg-warning text-app",
  info: "bg-accent text-accent-ink", discovery: "bg-[color:var(--identity-purple,var(--color-accent))] text-app",
};
export const BADGE_SIZE: Record<string, string> = {
  sm: "h-5 px-2 text-note leading-5", md: "h-[22px] px-[9px] text-small leading-[22px]", lg: "h-[26px] px-[11px] text-label leading-[26px]",
};

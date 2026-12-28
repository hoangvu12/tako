import type { CSSProperties } from "react";

export function slidingFill(part: "segmented-control-indicator" | "active-tab"): CSSProperties {
  const edge = (name: string) => `var(--${part}-${name})`;
  return { position: "absolute", left: edge("left"), right: edge("right"), top: edge("top"), height: edge("height") };
}

export const FRONT_EDGE_LEADS = [
  "data-[activation-direction=right]:[transition:right_180ms_var(--tako-ease-out),left_280ms_var(--tako-ease-out)]",
  "data-[activation-direction=left]:[transition:left_180ms_var(--tako-ease-out),right_280ms_var(--tako-ease-out)]",
  "motion-reduce:transition-none!",
].join(" ");

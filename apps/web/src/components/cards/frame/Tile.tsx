import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { TILE_SURFACE } from "./Shell";

export function Tile({ className, style, children }: { className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <div style={style} className={cn(
      "relative flex min-w-0 flex-col overflow-hidden rounded-[22px] transition-colors duration-[120ms] ease-out",
      TILE_SURFACE,
      "has-[[data-tile-opener]:hover]:bg-[color-mix(in_srgb,var(--color-ink)_8%,var(--color-card))]",
      "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:opacity-0 after:ring-2 after:ring-inset after:ring-focus",
      "has-[[data-tile-opener]:focus-visible]:after:opacity-100",
      className,
    )}>{children}</div>
  );
}

export function TileOpener({ onOpen, className, children }: { onOpen: () => void; className?: string; children: ReactNode }) {
  return <button type="button" data-tile-opener="" onClick={onOpen} className={cn("flex w-full min-w-0 cursor-pointer flex-col text-start outline-none", className)}>{children}</button>;
}

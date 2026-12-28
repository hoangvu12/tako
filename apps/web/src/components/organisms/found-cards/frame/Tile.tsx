import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { TILE_SURFACE } from "./Shell";
import { Pressable } from "@/components/atoms/Pressable";

export function Tile({ className, style, children }: { className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <div style={style} className={cn(
      "flex min-w-0 flex-col overflow-hidden rounded-[22px] transition-colors duration-[120ms] ease-out",
      TILE_SURFACE,
      "has-[[data-tile-opener]:hover]:bg-[color-mix(in_srgb,var(--color-ink)_8%,var(--color-card))]",
      "has-[[data-tile-opener]:focus-visible]:bg-[color-mix(in_srgb,var(--color-ink)_8%,var(--color-card))]",
      className,
    )}>{children}</div>
  );
}

export function TileOpener({ onOpen, className, children }: { onOpen: () => void; className?: string; children: ReactNode }) {
  return <Pressable data-tile-opener="" onClick={onOpen} className={cn("flex w-full min-w-0 flex-col text-start", className)}>{children}</Pressable>;
}

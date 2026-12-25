import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { CardKind } from "../../../../../../packages/shared/cards/card";

export const BOX_SURFACE = "bg-card shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_12%,transparent),0_2px_8px_rgb(0_0_0/0.08)] [@container_style(--code-color-scheme:dark)]:shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_12%,transparent),0_2px_8px_rgb(0_0_0/0.24)]";
export const TILE_SURFACE = "bg-card shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_12%,transparent),0_1px_4px_rgb(0_0_0/0.06),0_6px_12px_rgb(0_0_0/0.08)] [@container_style(--code-color-scheme:dark)]:shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_12%,transparent),0_1px_4px_rgb(0_0_0/0.24),0_6px_12px_rgb(0_0_0/0.24)]";

export function CardRoot({ kind, className, children }: { kind: CardKind; className?: string; children: ReactNode }) {
  return <div data-card={kind} className={cn("w-full min-w-0 font-normal tracking-normal text-ink", className)}>{children}</div>;
}

export function Box({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("w-full overflow-hidden rounded-[24px]", BOX_SURFACE, className)}>{children}</div>;
}

export function Header({ title, subtitle, alone = false }: { title: string; subtitle?: string; alone?: boolean }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5 px-4 pt-3.5", alone ? "pb-4" : "pb-1")}>
      <h3 dir="auto" className="truncate text-[15px] font-semibold leading-[22px]">{title}</h3>
      {subtitle && <p dir="auto" className="truncate text-[14px] leading-5 text-ink-secondary">{subtitle}</p>}
    </div>
  );
}

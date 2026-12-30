import type { ReactNode } from "react";
import { Menu, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";
import { haptic } from "../haptics";

export const ROUND_GLASS = "takeover-glass pointer-events-auto inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/75 disabled:opacity-45";

export function TakeoverMenuButton({ id, label, items, side, align, children }: {
  id: "more" | "clipboard";
  label: string;
  items: readonly MenuRow[];
  side?: "top" | "bottom";
  align: "start" | "end";
  children: ReactNode;
}) {
  return (
    <Menu label={label} rows={items} side={side} align={align} onOpenChange={(open) => { if (open) haptic("tap"); }}>
      <MenuTrigger aria-label={label} title={label} data-takeover-glass={id} className={ROUND_GLASS}>{children}</MenuTrigger>
    </Menu>
  );
}

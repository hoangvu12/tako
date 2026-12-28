import { useRef, type ReactNode } from "react";
import { Pressable } from "@/components/atoms/Pressable";
import { Menu, MenuTrigger } from "@/components/molecules/Menu";
import { haptic } from "../haptics";
import type { MobilePlatform } from "../platform";
import { toNativeMenu, type TakeoverMenuItem } from "./takeover-menu";

export const ROUND_GLASS = "takeover-glass pointer-events-auto inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/75 disabled:opacity-45";

export function TakeoverMenuButton({ id, label, items, platform, side, align, children }: {
  id: "more" | "clipboard";
  label: string;
  items: readonly TakeoverMenuItem[];
  platform: MobilePlatform;
  side?: "top" | "bottom";
  align: "start" | "end";
  children: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const face = { ref: button, "aria-label": label, title: label, "data-takeover-glass": id, className: ROUND_GLASS };
  const showSystemMenu = platform.showMenu;
  if (showSystemMenu) {
    const pick = async () => {
      haptic("tap");
      const { left: x, top: y, width, height } = button.current!.getBoundingClientRect();
      const picked = await showSystemMenu({ x, y, width, height }, toNativeMenu(items));
      items.find((item) => item.key === picked)?.onSelect();
    };
    return <Pressable {...face} onClick={() => void pick()}>{children}</Pressable>;
  }
  const rows = items.map(({ onSelect, separated, ...item }) => ({ ...item, startsGroup: separated, onSelect: () => onSelect() }));
  return (
    <Menu label={label} rows={rows} side={side} align={align} onOpenChange={(open) => { if (open) haptic("tap"); }}>
      <MenuTrigger {...face}>{children}</MenuTrigger>
    </Menu>
  );
}

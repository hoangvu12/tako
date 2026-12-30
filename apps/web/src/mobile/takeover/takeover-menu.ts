import type { ReactNode } from "react";
import type { SystemMenuAction } from "../platform";

export interface TakeoverMenuItem extends SystemMenuAction {
  onSelect: (text?: string) => void;
  icon?: ReactNode;
  toggles?: boolean;
}

export function toNativeMenu(items: readonly TakeoverMenuItem[]): SystemMenuAction[] {
  return items.map(({ onSelect: _onSelect, icon: _icon, toggles: _toggles, ...action }) => action);
}

import type { CSSProperties } from "react";
import { PanelLeft } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { setSidebarDensity, useSidebarDensity } from "@/lib/sidebar-preferences";
import { useStore } from "@/state/store";
import { glideColumns } from "@/components/organisms/app-frame/column-glide";
import { shortcutInText } from "@/components/atoms/ShortcutHint";

export function useSidebarToggle() {
  const collapsed = useSidebarDensity() === "icons";
  const { dispatch } = useStore();
  const toggle = () => glideColumns(() => {
    if (collapsed) dispatch({ type: "openSidebar" });
    setSidebarDensity(collapsed ? "comfortable" : "icons");
  }, { turnsSidebar: true });
  return { collapsed, toggle };
}

export function SidebarToggle({ iconSize, className, style }: { iconSize: number; className: string; style?: CSSProperties }) {
  const { collapsed, toggle } = useSidebarToggle();
  const label = t(collapsed ? "sidebar.expand" : "sidebar.collapse");
  return (
    <button
      type="button"
      data-sidebar-toggle
      data-morph="sidebar-toggle"
      aria-label={label}
      aria-expanded={!collapsed}
      title={`${label} (${shortcutInText("toggle-sidebar")})`}
      onClick={toggle}
      className={cn("max-md:hidden", className)}
      style={style}
    >
      <PanelLeft size={iconSize} aria-hidden="true" />
    </button>
  );
}

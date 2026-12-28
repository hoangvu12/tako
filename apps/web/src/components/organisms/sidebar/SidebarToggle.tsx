import type { CSSProperties } from "react";
import { PanelLeft } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { setSidebarDensity, useSidebarDensity } from "@/lib/sidebar-preferences";
import { useStoreRef } from "@/state/store-ref";
import { glideColumns } from "@/components/organisms/app-frame/column-glide";
import { Pressable } from "@/components/atoms/Pressable";
import { SIMPLE_TOP_BUTTON } from "@/components/organisms/sidebar/SidebarSimpleTop";
import { shortcutInText } from "@/components/atoms/ShortcutHint";

export function useSidebarToggle() {
  const collapsed = useSidebarDensity() === "icons";
  const { dispatch } = useStoreRef();
  const toggle = () => glideColumns(() => {
    if (collapsed) dispatch({ type: "openSidebar" });
    setSidebarDensity(collapsed ? "comfortable" : "icons");
  }, { turnsSidebar: true });
  return { collapsed, toggle };
}

export function SidebarToggle({ style }: { style?: CSSProperties }) {
  const { collapsed, toggle } = useSidebarToggle();
  const label = t(collapsed ? "sidebar.expand" : "sidebar.collapse");
  return (
    <Pressable
      data-sidebar-toggle
      data-morph="sidebar-toggle"
      aria-label={label}
      aria-expanded={!collapsed}
      title={`${label} (${shortcutInText("toggle-sidebar")})`}
      onClick={toggle}
      className={cn("max-md:hidden", SIMPLE_TOP_BUTTON)}
      style={style}
    >
      <PanelLeft size={16} aria-hidden="true" />
    </Pressable>
  );
}

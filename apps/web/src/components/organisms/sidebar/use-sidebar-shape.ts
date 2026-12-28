import { useSidebarDensity } from "@/lib/sidebar-preferences";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import type { SidebarShape } from "./sidebar-order";

export function useSidebarShape(): SidebarShape {
  const phone = useMediaQuery(PHONE_LAYOUT, false);
  const rail = useSidebarDensity() === "icons";
  return rail ? "rail" : phone ? "phone" : "wide";
}

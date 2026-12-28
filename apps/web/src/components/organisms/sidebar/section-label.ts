import { t } from "@/lib/i18n";
import { BOTS_SECTION_ID, PINNED_SECTION_ID, sidebarSectionLabel } from "@/lib/sidebar-layout";

export function sectionLabel(id: string): string {
  if (id === PINNED_SECTION_ID) return t("sidebar.section.pinned");
  return id === BOTS_SECTION_ID ? t("sidebar.section.bots") : sidebarSectionLabel(id);
}

export const sectionHeading = (id: string): string => (id === BOTS_SECTION_ID ? t("sidebar.grok.unassigned") : sectionLabel(id));

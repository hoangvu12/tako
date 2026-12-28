import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { ChevronDown } from "@/icons";
import { ELEVATED_FLOAT, ELEVATED_HOVER } from "@/components/atoms/elevated";
import { Menu, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";
import { useDesigns } from "@/state/server-data/designs";
import { useStore } from "@/state/store";
import type { TabOf } from "@/components/organisms/right-side/tab-kinds";

export function DesignSwitcher({ tab, name }: { tab: TabOf<"design">; name: string }) {
  const { dispatch } = useStore();
  const designs = useDesigns(tab.botId).value ?? [];
  const shown = designs.find(({ id }) => id === tab.designId)?.name ?? name;
  if (!designs.some(({ id }) => id !== tab.designId)) return null;
  const rows = designs.map(({ id, name, revision }): MenuRow => ({
    key: id, label: name, checked: id === tab.designId,
    onSelect: () => dispatch({ type: "openTab", tab: { ...tab, designId: id, name, look: { revision, screens: [], takesFocus: true } } }),
  }));
  return (
    <Menu label={t("design.switcher.menu")} rows={rows} align="start" dense>
      <MenuTrigger
        data-canvas-name=""
        aria-label={t("design.switcher.open", { name: shown })}
        className={cn("pointer-events-auto relative flex h-9 min-w-0 items-center cursor-pointer rounded-full pe-9 ps-4 text-[14px] font-medium leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus", ELEVATED_FLOAT, ELEVATED_HOVER)}
      >
        <span dir="auto" data-tip-clipped={shown} className="min-w-0 truncate">{shown}</span>
        <ChevronDown size={16} aria-hidden="true" className="absolute end-3 text-ink-secondary" />
      </MenuTrigger>
    </Menu>
  );
}

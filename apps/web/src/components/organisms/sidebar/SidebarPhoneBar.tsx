import { LayoutGrid, Puzzle, Search, X } from "@/icons";

import { BareField } from "@/components/atoms/BareField";
import { IconButton } from "@/components/atoms/IconButton";
import { t } from "@/lib/i18n";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";

import { Menu, MenuTrigger } from "@/components/molecules/Menu";

export function SidebarPhoneBar({ query, onQuery }: { query: string; onQuery: (query: string) => void }) {
  const { dispatch } = useStoreRef();
  const appsOpen = useStorePart((state) => state.pluginsOpen);
  const apps = { key: "apps", label: t("sidebar.nav.apps"), icon: <Puzzle size={16} />, current: appsOpen, onSelect: () => dispatch({ type: "togglePlugins", open: true }) };
  return (
    <div data-sidebar-phone-bar className="px-3 pb-3 pt-1">
      <div className="flex items-center gap-2">
        <Menu label={t("sidebar.tools")} rows={[apps]} side="top" align="start">
          <MenuTrigger aria-label={t("sidebar.tools")} title={t("sidebar.tools")} className="flex size-11 shrink-0 items-center justify-center rounded-full border border-transparent bg-card text-ink aria-expanded:bg-raised">
            <LayoutGrid size={19} aria-hidden="true" />
          </MenuTrigger>
        </Menu>
        <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-transparent bg-card pl-3.5 pr-0.5 text-ink-secondary">
          <Search size={17} aria-hidden="true" className="shrink-0" />
          <BareField
            value={query}
            onValueChange={onQuery}
            onKeyDown={(event) => event.key === "Escape" && onQuery("")}
            placeholder={t("sidebar.search")}
            aria-label={t("sidebar.searchAria")}
            enterKeyHint="search"
            className="flex-1 text-[16px] placeholder:text-ink-secondary"
          />
          {query !== "" && (
            <IconButton size="large" label={t("sidebar.searchClose")} onClick={() => onQuery("")}><X size={15} /></IconButton>
          )}
        </div>
      </div>
    </div>
  );
}

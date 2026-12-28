import { LayoutGrid, Puzzle } from "@/icons";

import { IconButton } from "@/components/atoms/IconButton";
import { t } from "@/lib/i18n";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";

import { Menu, MenuTrigger } from "@/components/molecules/Menu";
import { SearchField } from "@/components/molecules/SearchField";

export function SidebarPhoneBar({ query, onQuery }: { query: string; onQuery: (query: string) => void }) {
  const { dispatch } = useStoreRef();
  const appsOpen = useStorePart((state) => state.pluginsOpen);
  const apps = { key: "apps", label: t("sidebar.nav.apps"), icon: <Puzzle size={16} />, current: appsOpen, onSelect: () => dispatch({ type: "togglePlugins", open: true }) };
  return (
    <div data-sidebar-phone-bar className="px-3 pb-3 pt-1">
      <div className="flex items-center gap-2">
        <Menu label={t("sidebar.tools")} rows={[apps]} side="top" align="start">
          <MenuTrigger render={<IconButton size="page" look="filled" label={t("sidebar.tools")}><LayoutGrid size={18} /></IconButton>} />
        </Menu>
        <SearchField size="page" value={query} onChange={onQuery} label={t("sidebar.searchAria")} placeholder={t("sidebar.search")} enterKeyHint="search" className="flex-1" />
      </div>
    </div>
  );
}

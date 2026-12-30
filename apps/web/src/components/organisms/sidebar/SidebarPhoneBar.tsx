import { IconButton } from "@/components/atoms/IconButton";
import { Icon } from "@/components/atoms/icons/Icon";
import { SearchField } from "@/components/molecules/SearchField";
import { openConnectApps, preloadConnectApps } from "@/components/organisms/connect-apps";
import { t } from "@/lib/i18n";

export function SidebarPhoneBar({ query, onQuery }: { query: string; onQuery: (query: string) => void }) {
  return (
    <div data-sidebar-phone-bar className="px-3 pb-3 pt-1">
      <div className="flex items-center gap-2">
        <IconButton size="page" look="filled" label={t("sidebar.connectApps")} onPointerEnter={preloadConnectApps} onFocus={preloadConnectApps} onClick={() => openConnectApps()}><Icon name="grid-plus" size={18} /></IconButton>
        <SearchField size="page" value={query} onChange={onQuery} label={t("sidebar.searchAria")} placeholder={t("sidebar.search")} enterKeyHint="search" className="flex-1" />
      </div>
    </div>
  );
}

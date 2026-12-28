import { Loader2 } from "@/icons";
import { t } from "@/lib/i18n";
import { useSavedListWaking } from "@/lib/app-loading";
import { backgroundSyncing } from "@/state/store";
import { useStorePart } from "@/state/store-part";

export function SidebarSyncing() {
  const waking = useSavedListWaking(useStorePart((state) => state.source === "saved"));
  const syncing = useStorePart(backgroundSyncing);
  if (!waking && !syncing) return null;
  return <span data-sidebar-status="" title={waking ? t("app.loading.waking") : undefined} className="flex h-4 min-w-0 flex-wrap items-center justify-end gap-y-2 overflow-hidden">
    {syncing && <Loader2 size={12} data-sidebar-syncing className="my-0.5 shrink-0 animate-spin text-ink-tertiary motion-reduce:animate-none" aria-label={waking ? undefined : t("sidebar.syncing")} aria-hidden={waking || undefined} />}
    {waking && <span role="status" data-sidebar-waking="" className="ms-1.5 whitespace-nowrap text-[12px] leading-4 text-ink-tertiary">{t("app.loading.waking")}</span>}
  </span>;
}

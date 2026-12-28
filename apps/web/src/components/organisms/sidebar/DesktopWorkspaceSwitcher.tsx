import { useEffect, useState } from "react";
import { Pressable } from "@/components/atoms/Pressable";
import { ChevronDown, Cloud, Laptop } from "@/icons";
import { cloudColor } from "@/lib/cloud-look";
import { t } from "@/lib/i18n";
import { CloudTile } from "@/components/organisms/computers/cloud-buy-parts";
import { Problem } from "@/components/molecules/Problem";

export type WorkspacePlace = ReturnType<typeof useWorkspacePlace>;

/**
 * Security: the dropdown is native; a remote workspace cannot choose a destination or read the other workspaces saved
 * here.
 */
export function useWorkspacePlace() {
  const bridge = window.takoDesktop?.workspaces;
  const [current, setCurrent] = useState<{ local: boolean; name: string; origin?: string; color?: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    const read = () => void bridge?.state().then((state) => { if (alive) setCurrent(state); }).catch(() => {});
    read();
    const off = bridge?.onChanged?.(read);
    return () => { alive = false; off?.(); };
  }, [bridge]);
  const openMenu = () => {
    if (!bridge || open) return;
    setError(""); setOpen(true);
    void bridge.menu().catch(() => setError(t("sidebar.switchServerError")))
      .finally(() => setOpen(false));
  };
  return { bridge, current, open, error, openMenu, switchable: Boolean(bridge) };
}

export function DesktopWorkspaceSwitcher() {
  const { bridge, current, open, error, openMenu } = useWorkspacePlace();
  if (!bridge) return null;
  const name = current?.name ?? t("sidebar.servers");
  const Icon = current?.local === false ? Cloud : Laptop;
  return <div className="px-3 py-1.5">
    <Pressable aria-label={t("sidebar.switchServer", { name })} aria-haspopup="menu" aria-expanded={open}
      data-tour="server-switcher" title={current?.origin ? `${name} · ${current.origin}` : name}
      onClick={openMenu}
      className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] font-medium text-ink hover:bg-control"
      style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}>
      {cloudColor(current?.color) ? <CloudTile color={current?.color} size={20} /> : <Icon size={16} className="shrink-0 text-ink-secondary" />}
      <span className="min-w-0 flex-1 truncate">{name}</span><ChevronDown size={13} className="shrink-0 text-ink-secondary" />
    </Pressable>
    <Problem at="inline" className="mt-1">{error}</Problem>
  </div>;
}

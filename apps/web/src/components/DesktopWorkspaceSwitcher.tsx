import { useEffect, useState } from "react";
import { ChevronDown, Cloud, Laptop } from "../icons";
import { cloudColor } from "@/lib/cloud-look";
import { t } from "@/lib/i18n";
import { CloudTile } from "./cloud-buy/parts";

export function openServerMenu(bridge: { menu: () => Promise<void> }): Promise<void> {
  return bridge.menu();
}

export type WorkspacePlace = ReturnType<typeof useWorkspacePlace>;

/**
 * Security: the dropdown is native; a remote workspace cannot choose a destination or read the other workspaces saved
 * here.
 */
export function useWorkspacePlace() {
  const bridge = window.duskDesktop?.workspaces;
  const [current, setCurrent] = useState<{ local: boolean; name: string; origin?: string; color?: string; home?: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    const read = () => void bridge?.state().then((state) => { if (alive) setCurrent(state); }).catch(() => {});
    read();
    // Main's word that a place changed (its colour, say): the switcher's dot follows.
    const off = bridge?.onChanged?.(read);
    return () => { alive = false; off?.(); };
  }, [bridge]);
  const openMenu = () => {
    if (!bridge || open) return;
    setError(""); setOpen(true);
    void openServerMenu(bridge).catch(() => setError(t("sidebar.switchServerError")))
      .finally(() => setOpen(false));
  };
  return { bridge, current, open, error, openMenu, switchable: Boolean(bridge) && current?.home !== true };
}

/** The place on screen and the native Server menu. */
export function DesktopWorkspaceSwitcher() {
  const { bridge, current, open, error, openMenu } = useWorkspacePlace();
  if (!bridge || current?.home === true) return null;
  const name = current?.name ?? t("sidebar.servers");
  const Icon = current?.local === false ? Cloud : Laptop;
  return <div className="px-3 py-1.5">
    <button type="button" aria-label={t("sidebar.switchServer", { name })} aria-haspopup="menu" aria-expanded={open}
      data-tour="server-switcher" title={current?.origin ? `${name} · ${current.origin}` : name}
      onClick={openMenu}
      className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] font-medium text-ink hover:bg-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}>
      {cloudColor(current?.color) ? <CloudTile color={current?.color} size={20} /> : <Icon size={16} className="shrink-0 text-ink-secondary" />}
      <span className="min-w-0 flex-1 truncate">{name}</span><ChevronDown size={13} className="shrink-0 text-ink-secondary" />
    </button>
    {error && <p role="alert" className="mt-1 text-[11px] text-danger">{error}</p>}
  </div>;
}

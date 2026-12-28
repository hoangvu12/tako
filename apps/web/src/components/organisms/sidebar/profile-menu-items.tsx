import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { ShortcutHint } from "@/components/atoms/ShortcutHint";
import { menuGroups, type MenuRow } from "@/components/molecules/Menu";
import { CloudTile } from "@/components/organisms/computers/cloud-buy-parts";
import { openStartFresh } from "@/components/organisms/settings/StartFreshHost";
import { Check, Cloud, FileText, Gauge, Info, Keyboard, Laptop, Settings as SettingsIcon, Smartphone } from "@/icons";
import { devToolsShown } from "@/lib/bots-elsewhere";
import { cloudColor } from "@/lib/cloud-look";
import { t } from "@/lib/i18n";
import type { ConnectPhoneEntry } from "@/lib/phone-pairing";
import { canSaveLogs, saveLogs } from "@/lib/trail";
import type { WorkspacePlace } from "./DesktopWorkspaceSwitcher";

export function phoneMenuItems({
  entry,
  connected,
  onConnect,
}: {
  entry: ConnectPhoneEntry | null;
  connected: boolean;
  onConnect: () => void;
}): MenuRow[] {
  if (!entry) return [];
  return [{
    key: "connect-phone",
    label: t("sidebar.menu.connectPhone"),
    note: t(entry.subtitleKey),
    icon: <Smartphone size={16} />,
    end: entry.target === "computer" && connected ? <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-success" /> : undefined,
    onSelect: onConnect,
  } satisfies MenuRow];
}

export function placeMenuItems(place: Pick<WorkspacePlace, "current" | "openMenu" | "switchable">): MenuRow[] {
  if (!place.switchable) return [];
  const here = <Check size={14} aria-hidden="true" />;
  const current = place.current;
  const icon = cloudColor(current?.color) ? <CloudTile color={current?.color} size={16} />
    : current?.local === false ? <Cloud size={16} /> : <Laptop size={16} />;
  return current ? [{ key: "place", label: current.name, icon, end: here, onSelect: place.openMenu }] : [];
}

export function profileMenuItems({
  phone,
  update,
  onUsage,
  onSettings,
  onShortcuts,
  onAbout,
}: {
  phone: MenuRow[];
  update: MenuRow;
  onUsage: () => void;
  onSettings: () => void;
  onShortcuts: () => void;
  onAbout: () => void;
}): MenuRow[] {
  const local: MenuRow[] = [
    ...(canSaveLogs() ? [{ key: "save-logs", label: t("settings.logs.save"), icon: <FileText size={16} />, onSelect: () => void saveLogs().catch(() => {}) } satisfies MenuRow] : []),
    {
      key: "shortcuts",
      label: t("sidebar.menu.shortcuts"),
      icon: <Keyboard size={16} />,
      end: <ShortcutHint id="shortcuts-cheat-sheet" />,
      onSelect: onShortcuts,
    },
    { key: "about", label: t("sidebar.menu.about"), icon: <Info size={16} />, onSelect: onAbout },
    ...devItems(<Icon name="code" size={16} />),
  ];
  const usageItem: MenuRow = {
    key: "usage",
    label: t("settings.section.usage"),
    icon: <Gauge size={16} />,
    onSelect: onUsage,
  };
  const settings: MenuRow = { key: "settings", label: t("sidebar.menu.settings"), icon: <SettingsIcon size={16} />, onSelect: onSettings };
  return [usageItem, ...phone, ...local, settings, update];
}

function devItems(icon: ReactNode): MenuRow[] {
  return devToolsShown() ? [{ key: "dev-fresh-install", label: t("startFresh.devMenu"), icon, startsGroup: true, onSelect: openStartFresh }] : [];
}

export function grokProfileMenuItems({ onGetApp, onShortcuts, onAbout, onSettings, onNeedsYou, places }: {
  onNeedsYou?: () => void;
  onGetApp?: () => void;
  onShortcuts: () => void;
  onAbout: () => void;
  onSettings: () => void;
  places: MenuRow[];
}): MenuRow[] {
  const icon = (name: IconName) => <Icon name={name} size={16} />;
  const menu = [
    onGetApp ? { key: "mobile", label: t("sidebar.menu.connectPhone"), icon: icon("device-mobile"), onSelect: onGetApp } : null,
    { key: "shortcuts", label: t("sidebar.menu.shortcuts"), icon: icon("keyboard"), onSelect: onShortcuts },
    canSaveLogs() ? { key: "save-logs", label: t("settings.logs.save"), icon: icon("file-list"), onSelect: () => void saveLogs().catch(() => {}) } : null,
    { key: "about", label: t("sidebar.menu.about"), icon: icon("info"), onSelect: onAbout },
    ...devItems(icon("code")),
    { key: "settings", label: t("sidebar.menu.settings"), icon: icon("gear"), onSelect: onSettings },
  ];
  const needsYou = onNeedsYou ? { key: "needs-you", label: t("sidebar.account.automationsNeedYou"), icon: icon("alarm-clock"), dot: "danger", onSelect: onNeedsYou } as const : null;
  return menuGroups([[needsYou], menu, places]);
}

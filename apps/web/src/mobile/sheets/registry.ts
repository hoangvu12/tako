import type { ComponentType } from "react";
import { lazyScreen } from "@/components/organisms/app-frame/lazy-screen";
import type { MobileSheet, OpenSheet } from "../sheets";

export interface SheetPageProps<K extends MobileSheet["kind"] = MobileSheet["kind"]> {
  sheet: Extract<MobileSheet, { kind: K }>;
  open: boolean;
  onClose: () => void;
  onOpenSheet: OpenSheet;
  onOpenChat: (id: string) => void;
}

export const SHEET_PAGES: { [K in Exclude<MobileSheet["kind"], "profile" | "computer">]: ComponentType<SheetPageProps<K>> } = {
  settings: lazyScreen("SettingsSheet", async () => (await import("./SettingsSheet")).SettingsSheet),
  notifications: lazyScreen("NotificationsSheet", async () => (await import("./NotificationsSheet")).NotificationsSheet),
  search: lazyScreen("SearchSheet", async () => (await import("./SearchSheet")).SearchSheet),
  create: lazyScreen("CreateBotSheet", async () => (await import("./CreateBotSheet")).CreateBotSheet),
  routines: lazyScreen("RoutinesSheet", async () => (await import("./RoutinesSheet")).RoutinesSheet),
  vault: lazyScreen("VaultSheet", async () => (await import("./VaultSheet")).VaultSheet),
};

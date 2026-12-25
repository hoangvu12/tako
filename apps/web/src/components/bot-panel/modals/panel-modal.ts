import { useSyncExternalStore } from "react";

import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { BOT_SETTINGS_LABELS, type BotSettingsRow } from "../../../../../../packages/shared/app-places";

export type SheetPage = BotSettingsRow;

export function sheetLabel(page: SheetPage, bot: Pick<Bot, "name">): string {
  return t(BOT_SETTINGS_LABELS[page], { name: bot.name });
}

export interface ModalRequest {
  page: SheetPage;
  nonce: number;
}

let pending: ModalRequest | null = null;
let count = 0;
const watchers = new Set<() => void>();
// a request can be made while the panel renders: tell the watchers after it
const notify = () => queueMicrotask(() => { for (const watch of Array.from(watchers)) watch(); });

export function requestPanelModal(page: SheetPage): void {
  pending = { page, nonce: ++count };
  notify();
}

export function takePanelModalRequest(request: ModalRequest): void {
  if (pending !== request) return;
  pending = null;
  notify();
}

function subscribe(watch: () => void) {
  watchers.add(watch);
  return () => {
    watchers.delete(watch);
  };
}

const snapshot = () => pending;

export function usePanelModalRequest(): ModalRequest | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** The dialog asked for and not yet opened, if any. */
export function pendingPanelModal(): ModalRequest | null {
  return pending;
}

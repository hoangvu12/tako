import { useSyncExternalStore } from "react";

import { t } from "@/lib/i18n";
import type { JobRef } from "@/state/server-data/known-jobs";
import type { Bot } from "@/state/store";
import { BOT_SETTINGS_LABELS, type BotSettingsPage } from "../../../../../../../packages/shared/app-places";

export type SheetPage = BotSettingsPage;

export function sheetLabel(page: SheetPage, bot: Pick<Bot, "name">): string {
  return t(BOT_SETTINGS_LABELS[page], { name: bot.name });
}

export interface ModalRequest {
  page: SheetPage;
  job?: JobRef;
  nonce: number;
}

let pending: ModalRequest | null = null;
let count = 0;
const watchers = new Set<() => void>();
const notify = () => { for (const watch of Array.from(watchers)) watch(); };

export function requestPanelModal(page: SheetPage, job?: JobRef): void {
  pending = { page, ...(job ? { job } : {}), nonce: ++count };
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

export function pendingPanelModal(): ModalRequest | null {
  return pending;
}

export function usePanelModalRequest(): ModalRequest | null {
  return useSyncExternalStore(subscribe, pendingPanelModal, pendingPanelModal);
}

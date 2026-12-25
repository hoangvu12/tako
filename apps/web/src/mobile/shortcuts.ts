import { useEffect, useRef } from "react";
import type { Action, AppState } from "@/state/store";
import type { MobileConnectionRecord } from "../../../../packages/shared/mobile-link";
import type { MobilePlatform } from "./platform";

export interface ShortcutBot { id: string; name: string }

/** The phone's app shortcuts (android/.../ShortcutsPlugin.java). */
export interface ShortcutsBridge {
  /** The bots of the place on screen, offered by name; `places`: every place still on the phone, the rest are forgotten. */
  setBots(update: { place: string; placeName: string; bots: ShortcutBot[]; places: string[] }): void;
  /** Forgets every bot, for a phone with no place left. */
  forget(): void;
}

export function shortcutBots(bots: AppState["bots"]): ShortcutBot[] {
  return bots.filter((bot) => bot.name.trim()).map((bot) => ({ id: bot.id, name: bot.name.trim() }));
}

/** Keeps the phone's list of bots in step with the place on screen. */
export function useShortcuts({ platform, state, place, connections, loaded }: {
  platform: MobilePlatform;
  state: AppState;
  dispatch: (action: Action) => void;
  place: string | null;
  connections: readonly MobileConnectionRecord[];
  loaded: boolean;
  switchTo: (id: string) => Promise<void>;
  openChat: (id: string) => void;
}) {
  const shortcuts = platform.shortcuts;
  const record = connections.find((one) => one.id === place);
  const environment = record?.environmentId ?? null;
  const published = useRef("");

  const bots = state.hydrated ? shortcutBots(state.bots) : null;
  const update = shortcuts && environment && record && bots
    ? { place: environment, placeName: record.label.trim(), bots, places: connections.map((one) => one.environmentId) } : null;
  const key = update ? JSON.stringify(update) : loaded && connections.length === 0 ? "none" : "";
  const shown = useRef(update);
  shown.current = update;
  useEffect(() => {
    if (!shortcuts || !key || key === published.current) return;
    published.current = key;
    if (shown.current) shortcuts.setBots(shown.current);
    else shortcuts.forget();
  }, [shortcuts, key]);
}

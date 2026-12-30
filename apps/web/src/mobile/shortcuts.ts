import { useEffect, useRef } from "react";
import type { AppState } from "@/state/store";
import type { MobileConnectionRecord } from "../../../../packages/shared/mobile-link";
import type { MobilePlatform } from "./platform";

export interface ShortcutBot { id: string; name: string }

export interface ShortcutsBridge {
  setBots(update: { place: string; placeName: string; bots: ShortcutBot[]; places: string[] }): void;
  forget(): void;
}

function shortcutBots(bots: AppState["bots"]): ShortcutBot[] {
  return bots.filter((bot) => bot.name.trim()).map((bot) => ({ id: bot.id, name: bot.name.trim() }));
}

export function useShortcuts({ platform, state, place, connections, loaded }: {
  platform: MobilePlatform;
  state: AppState;
  place: string | null;
  connections: readonly MobileConnectionRecord[];
  loaded: boolean;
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

import { useCallback, useEffect, useMemo, useRef } from "react";

import { rememberConversation } from "@/lib/last-conversation";
import { dataShown } from "@/state/saved-chat-list";
import type { AppState } from "@/state/store";
import type { MobileConnectionRecord, MobileOpenTarget } from "../../../../packages/shared/mobile-link";
import { tappedChat } from "./notification-taps";
import type { MobilePlatform } from "./platform";
import { savedInWindow } from "@/lib/saved";

const HELD_KEY = "tako.mobile.phoneAction.held";

function hold(target: MobileOpenTarget): string | null {
  try {
    const value = JSON.stringify(target);
    savedInWindow().setItem(HELD_KEY, value);
    return value;
  } catch { return null; }
}

function discard(value: string): void {
  try { if (savedInWindow().getItem(HELD_KEY) === value) savedInWindow().removeItem(HELD_KEY); } catch {}
}

export function launchOpening(platform: Pick<MobilePlatform, "launchOpens">): boolean {
  try { if (savedInWindow().getItem(HELD_KEY)) return true; } catch {}
  return platform.launchOpens?.() ?? false;
}

function takeHeld(): MobileOpenTarget | null {
  try {
    const saved = savedInWindow().getItem(HELD_KEY);
    savedInWindow().removeItem(HELD_KEY);
    const value: unknown = saved && JSON.parse(saved);
    return value && typeof value === "object" ? tappedChat(value as Record<string, unknown>) : null;
  } catch { return null; }
}

type Ready = { opens: boolean; listed: ((target: MobileOpenTarget) => boolean) | null };

function due(ready: Ready, target: MobileOpenTarget): boolean {
  return ready.opens || Boolean(ready.listed?.(target));
}

function savedListHas(state: Pick<AppState, "bots">, target: MobileOpenTarget, here: boolean): boolean {
  return here && state.bots.some((bot) => bot.id === target.botId);
}

export function usePhoneActions(platform: MobilePlatform, state: AppState, openTarget: (target: MobileOpenTarget) => void, routing: {
  place: string | null;
  connections: readonly Pick<MobileConnectionRecord, "id" | "environmentId">[];
  loaded: boolean;
  switchTo: (id: string) => Promise<void>;
}) {
  const { place, connections, loaded, switchTo } = routing;
  const queue = useRef<Array<{ target: MobileOpenTarget; order: number; resumed: boolean }>>([]);
  const arrived = useRef(0);
  const shown = useRef(0);
  const opens = Boolean(state.hydrated) && loaded;
  const fromSaved = !opens && loaded && dataShown(state);

  const here = useCallback((target: MobileOpenTarget) => {
    const source = target.environmentId;
    return !source || source === connections.find((one) => one.id === place)?.environmentId;
  }, [connections, place]);
  const latest = useRef(state);
  latest.current = state;
  const listed = useMemo(() => fromSaved ? (target: MobileOpenTarget) => savedListHas(latest.current, target, here(target)) : null, [fromSaved, here]);
  const readyRef = useRef<Ready>({ opens, listed });
  readyRef.current = { opens, listed };

  const run = useCallback((target: MobileOpenTarget, order: number, resumed = false) => {
    if (!here(target)) {
      if (resumed) return;
      const other = connections.find((one) => one.environmentId === target.environmentId);
      if (!other) return;
      const saved = hold(target);
      if (saved) void switchTo(other.id).catch(() => discard(saved));
      return;
    }
    if (order > shown.current) { shown.current = order; openTarget(target); }
  }, [connections, here, openTarget, switchTo]);
  const runRef = useRef(run);
  runRef.current = run;

  const firstRead = !state.hydrated;
  const prime = useCallback(() => {
    if (!firstRead || !loaded) return;
    const tapped = [...queue.current].reverse().find(({ target }) => here(target))?.target;
    if (tapped?.botId) rememberConversation(tapped.botId);
  }, [firstRead, here, loaded]);
  const primeRef = useRef(prime);
  primeRef.current = prime;

  useEffect(() => {
    const held = takeHeld();
    if (!held) return;
    const order = ++arrived.current;
    if (due(readyRef.current, held)) runRef.current(held, order, true);
    else { queue.current.unshift({ target: held, order, resumed: true }); primeRef.current(); }
  }, []);

  useEffect(() => platform.onPhoneAction?.((raw) => {
    const target = tappedChat(raw.data);
    if (!target) return;
    const order = ++arrived.current;
    if (due(readyRef.current, target)) run(target, order);
    else { queue.current.push({ target, order, resumed: false }); primeRef.current(); }
  }), [platform, run]);

  useEffect(prime, [prime]);

  useEffect(() => {
    if (!opens && !listed) return;
    for (const item of queue.current.splice(0)) {
      if (due({ opens, listed }, item.target)) run(item.target, item.order, item.resumed);
      else queue.current.push(item);
    }
  }, [opens, listed, run]);
  return useCallback(() => queue.current.length > 0, []);
}

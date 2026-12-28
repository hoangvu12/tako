import { useContext, useLayoutEffect, useState } from "react";
import type { AppState, Store } from "./store";
import { StoreRefContext, type LiveStore } from "./store-ref-context";

interface View {
  live: LiveStore;
  store: Store;
  isOutdatedBy(next: AppState): boolean;
}

function openView(live: LiveStore): View {
  const seen: Partial<AppState> = {};
  const read = (part: PropertyKey): unknown => {
    if (!Object.hasOwn(seen, part)) Reflect.set(seen, part, Reflect.get(live.shown(), part));
    return Reflect.get(seen, part);
  };
  const state = new Proxy(seen as AppState, {
    get: (_, part) => read(part),
    has: (_, part) => part in live.shown(),
    ownKeys: () => Reflect.ownKeys(live.shown()),
    getOwnPropertyDescriptor: (_, part) => part in live.shown()
      ? { value: read(part), enumerable: true, configurable: true, writable: true } : undefined,
  });
  const { dispatch, flushBotPatches, refreshInstances, refreshModels } = live;
  return {
    live,
    store: { state, dispatch, flushBotPatches, refreshInstances, refreshModels },
    isOutdatedBy: (next) => Reflect.ownKeys(seen).some((part) => !Object.is(Reflect.get(seen, part), Reflect.get(next, part))),
  };
}

export function useLiveStore(): Store | null {
  const ref = useContext(StoreRefContext);
  const live = ref && "onChange" in ref ? ref : null;
  const [held, hold] = useState(() => live && openView(live));
  const view = held?.live === live ? held : live && openView(live);
  if (view !== held) hold(view);
  useLayoutEffect(() => {
    if (!view) return;
    const follow = (next: AppState) => { if (view.isOutdatedBy(next)) hold(openView(view.live)); };
    follow(view.live.shown());
    return view.live.onChange(follow);
  }, [view]);
  return view && view.store;
}

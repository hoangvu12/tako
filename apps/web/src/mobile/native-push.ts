import { useEffect, useMemo, useRef } from "react";
import { flushSystemControls, wakeSystemControls } from "@/lib/system-control";
import { frames, sheetStep, sheetsUp } from "./chrome";
import type { MobileChrome } from "./platform";

let nextTokenId = 0;
function createPushToken(): string {
  nextTokenId += 1;
  return `push-${nextTokenId}`;
}

async function repainted(): Promise<void> {
  await frames(1);
  await flushSystemControls();
  await frames(1);
}

const popHandlers = new Map<string, () => void>();
const watchedChromes = new WeakSet<MobileChrome>();

function registerNativePop(chrome: MobileChrome, token: string, onPop: () => void): () => void {
  if (!watchedChromes.has(chrome) && chrome.onPagePopped) {
    watchedChromes.add(chrome);
    chrome.onPagePopped((tokens) => {
      let handled = false;
      for (const id of tokens) {
        const handler = popHandlers.get(id);
        if (handler) {
          popHandlers.delete(id);
          handled = true;
          handler();
        }
      }
      if (!handled) return;
      void repainted().then(() => chrome.finishPop?.());
    });
  }
  popHandlers.set(token, onPop);
  return () => { popHandlers.delete(token); };
}

export interface PushedPage {
  token: string;
  forget: () => void;
}

export interface NativePushSteps {
  live(): boolean;
  show(pushed: PushedPage | null): void;
  withdraw(pushed: PushedPage, why: "gone" | "uncommitted"): void;
  popped(pushed: PushedPage): void;
}

export async function pushNativePage(chrome: MobileChrome, steps: NativePushSteps): Promise<"pushed" | "shown" | "withdrawn"> {
  if (!steps.live()) return "withdrawn";
  const ok = await chrome.beginPush!();
  if (!steps.live()) {
    if (ok) await chrome.cancelPush?.();
    return "withdrawn";
  }
  if (!ok) {
    steps.show(null);
    await frames(1);
    await flushSystemControls();
    return "shown";
  }
  const token = createPushToken();
  const pushed: PushedPage = { token, forget: registerNativePop(chrome, token, () => steps.popped(pushed)) };
  steps.show(pushed);
  await frames(1);
  await flushSystemControls();
  await frames(2);
  if (!steps.live()) {
    pushed.forget();
    steps.withdraw(pushed, "gone");
    await chrome.cancelPush?.();
    return "withdrawn";
  }
  if (await chrome.commitPush!(token)) return "pushed";
  pushed.forget();
  steps.withdraw(pushed, "uncommitted");
  return "withdrawn";
}

export async function popNativePage(chrome: MobileChrome, token: string, hide: () => void): Promise<void> {
  const popped = await chrome.popPage!(token);
  hide();
  await repainted();
  if (popped) await chrome.finishPop?.();
}

export function dropNativePage(chrome: MobileChrome, token: string): void {
  if (!sheetsUp.system) return;
  sheetStep(async () => {
    await chrome.popPage?.(token, { animated: false });
    wakeSystemControls();
  });
}

export interface NativeTrail<T> {
  push(item: () => T, show: (item: T, trail: T[] | null) => void): boolean;
  back(): boolean;
  clear(): void;
}

export function useNativeTrail<T>(chrome: MobileChrome | null, onPopped: (removed: T[], left: T[]) => void): NativeTrail<T> {
  const entries = useRef<Array<{ item: T; pushed: PushedPage }>>([]);
  const mounted = useRef(true);
  const latestPopped = useRef(onPopped);
  latestPopped.current = onPopped;
  const native = chrome?.beginPush && chrome.commitPush && chrome.popPage ? chrome : null;

  const trail = useMemo<NativeTrail<T>>(() => {
    const items = () => entries.current.map((entry) => entry.item);
    const takeFrom = (pushed: PushedPage): T[] => {
      const at = entries.current.findIndex((entry) => entry.pushed === pushed);
      if (at < 0) return [];
      const removed = entries.current.splice(at);
      for (const entry of removed) entry.pushed.forget();
      return removed.map((entry) => entry.item);
    };
    const report = (removed: T[]) => {
      if (removed.length > 0 && mounted.current) latestPopped.current(removed, items());
    };
    return {
      push(item, show) {
        if (!native) return false;
        sheetStep(async () => {
          await pushNativePage(native, {
            live: () => mounted.current,
            show: (pushed) => {
              const carried = item();
              if (pushed) entries.current.push({ item: carried, pushed });
              show(carried, pushed ? items() : null);
            },
            withdraw: (pushed, why) => {
              const removed = takeFrom(pushed);
              if (why === "uncommitted") report(removed);
            },
            popped: (pushed) => report(takeFrom(pushed)),
          });
        });
        return true;
      },
      back() {
        if (!native) return false;
        const top = entries.current.pop();
        if (!top) return false;
        top.pushed.forget();
        sheetStep(() => popNativePage(native, top.pushed.token, () => report([top.item])));
        return true;
      },
      clear() {
        const remaining = entries.current.splice(0);
        for (const entry of remaining) entry.pushed.forget();
        if (native && remaining[0]) dropNativePage(native, remaining[0].pushed.token);
      },
    };
  }, [native]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      trail.clear();
    };
  }, [trail]);

  return trail;
}

import { useSyncExternalStore } from "react";
import { COSTUME_FOR_COLOR, isHalloweenBody, type StoredBodyId } from "../../../../packages/shared/bot-body";
import type { TakoColor } from "@/lib/mascot";
import { savedChoice } from "./saved-choice";

export const HALLOWEEN_DRESS_KEY = "tako-halloween-dress";

const dressUp = savedChoice(HALLOWEEN_DRESS_KEY, (saved) => saved !== "0", (enabled) => (enabled ? "1" : "0"), (changed) => {
  const skinObserver = new MutationObserver(changed);
  skinObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-skin"] });
  return () => skinObserver.disconnect();
});

export const readDressUp = dressUp.read;
export const setDressUp = dressUp.save;
export const useDressUp = (): boolean => dressUp.useChoice();

const readDressed = (): boolean => document.documentElement.dataset.skin === "halloween" && readDressUp();

export function useHalloweenDressed(): boolean {
  return useSyncExternalStore(dressUp.subscribe, readDressed, () => false);
}

export function wornBody(body: StoredBodyId | null | undefined, color: TakoColor, dressed: boolean): StoredBodyId | undefined {
  if (!dressed || isHalloweenBody(body)) return body ?? undefined;
  return COSTUME_FOR_COLOR[color] ?? body ?? undefined;
}

import { savedHereIfAllowed } from "./saved.ts";

/** Where the identity of the server this app paired with is kept. */
export interface SealPin {
  read(): Promise<string | null>;
  save(identity: string): Promise<void>;
}

const PAGE_KEY = "tako.seal.identity";

const pagePin: SealPin = {
  read: async () => savedHereIfAllowed()?.getItem(PAGE_KEY) ?? null,
  save: async (identity) => { savedHereIfAllowed()?.setItem(PAGE_KEY, identity); },
};

let placePin: SealPin | null = null;

/** Null on this computer's own server, which no device pairs with. */
export function currentSealPin(): SealPin | null {
  const page = (globalThis as { location?: { protocol: string } }).location;
  return placePin ?? (page?.protocol === "https:" ? pagePin : null);
}

export function pinSealsTo(pin: SealPin | null): void {
  placePin = pin;
}

export function forgetPageSealPin(): void {
  savedHereIfAllowed()?.removeItem(PAGE_KEY);
}

import { savedHereIfAllowed } from "./saved.ts";

export interface ServerIdentityPin {
  read(): Promise<string | null>;
  save(identity: string): Promise<void>;
}

const PAGE_KEY = "tako.seal.identity";

const pagePin: ServerIdentityPin = {
  read: async () => savedHereIfAllowed()?.getItem(PAGE_KEY) ?? null,
  save: async (identity) => { savedHereIfAllowed()?.setItem(PAGE_KEY, identity); },
};

let placePin: ServerIdentityPin | null = null;

function pageIsOnAPairedServer(): boolean {
  return (globalThis as { location?: { protocol: string } }).location?.protocol === "https:";
}

export function currentSealPin(): ServerIdentityPin | null {
  return placePin ?? (pageIsOnAPairedServer() ? pagePin : null);
}

export function pinSealsTo(pin: ServerIdentityPin | null): void {
  placePin = pin;
}

export function forgetPageSealPin(): void {
  savedHereIfAllowed()?.removeItem(PAGE_KEY);
}

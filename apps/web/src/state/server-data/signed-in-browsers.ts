import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import { snapshotArrays } from "../api";
import { sendTo, useChanges } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

export interface SignedInBrowser {
  id: string;
  label: string;
  scopes: string[];
  lastSeenAt: number;
}

interface SignedInBrowsers {
  sessions: SignedInBrowser[];
  current: string | null;
}

export interface SignInCode {
  id: string;
  code: string;
  expiresAt: number;
}

const LAST_SEEN_SENDS_NO_EVENT_MS = 60_000;
const PUBLIC_ADDRESS_SENDS_NO_EVENT_MS = 60_000;

const BROWSERS: Read<SignedInBrowsers> = {
  path: "/api/auth/sessions",
  due: { on: ["sign-ins"], afterMs: LAST_SEEN_SENDS_NO_EVENT_MS },
  answer: (body) => snapshotArrays(body as SignedInBrowsers, "sessions"),
};

interface PublicAddress {
  publicUrl: string | null;
}

const PUBLIC_ADDRESS: Read<PublicAddress> = {
  path: "/api/auth/pairing",
  due: { afterMs: PUBLIC_ADDRESS_SENDS_NO_EVENT_MS },
  answer: (body) => ({ publicUrl: (body as PublicAddress).publicUrl }),
};

export const useSignedInBrowsers = (mayPair: boolean): Shown<SignedInBrowsers> => useRead(mayPair ? BROWSERS : null);
export const usePublicAddress = (mayPair: boolean): Shown<PublicAddress> => useRead(mayPair ? PUBLIC_ADDRESS : null);

export function useSignOut(): { signOut(id: string): Promise<boolean>; isSigningOut(id: string): boolean; notSignedOut(id: string): string | undefined } {
  const { busy, failed, save } = useChanges(BROWSERS, "sign-ins", t("error.plain.generic"));
  return {
    signOut: (id) => save({ of: id, path: `/api/auth/sessions/${encodeURIComponent(id)}`, method: "DELETE",
      applied: (kept) => ({ ...kept, sessions: kept.sessions.filter((one) => one.id !== id) }) }),
    isSigningOut: busy,
    notSignedOut: failed,
  };
}

export const createSignInCode = (scopes: string[]): Promise<SignInCode> =>
  sendTo(THIS_DEVICE, { path: "/api/auth/pairing", method: "POST", body: { scopes } });

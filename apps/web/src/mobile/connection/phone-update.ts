import { useEffect, useState } from "react";
import { RELEASES_PAGE } from "../../../../../packages/shared/release-notes";
import { MIN_SERVER_API_LEVEL, phoneTooOld, serverApiLevel } from "../../../../../packages/shared/server-api";
import type { MobilePlatform } from "../platform";

/** the App Store's numeric id for the iPhone app (apps/site/releases.json "ios") */
export const IOS_APP_STORE_ID: string | null = "6834725640";
export const ANDROID_APP_URL = RELEASES_PAGE;

export function storeUrl(kind: MobilePlatform["kind"], iosId: string | null = IOS_APP_STORE_ID): string {
  if (kind === "android") return ANDROID_APP_URL;
  if (kind === "ios" && iosId) return `https://apps.apple.com/app/id${iosId}`;
  return RELEASES_PAGE;
}

const pageFetch: typeof fetch = (...args) => fetch(...args);

export type PlaceCompat = "ok" | "phone_old" | "place_old";

export function placeCompat(descriptor: unknown): PlaceCompat {
  if (phoneTooOld(descriptor)) return "phone_old";
  const level = serverApiLevel(descriptor);
  return level !== null && level < MIN_SERVER_API_LEVEL ? "place_old" : "ok";
}

export function usePlaceCompat(connection: string | null, fetchImpl: typeof fetch = pageFetch): PlaceCompat {
  const [compat, setCompat] = useState<PlaceCompat>("ok");
  useEffect(() => {
    setCompat("ok");
    if (!connection) return;
    let active = true;
    void fetchImpl("/.well-known/tako/environment", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((descriptor) => { if (active) setCompat(placeCompat(descriptor)); }, () => {});
    return () => { active = false; };
  }, [connection, fetchImpl]);
  return compat;
}

import { useEffect, useState } from "react";
import { RELEASES_PAGE } from "../../../../../packages/shared/release-notes";
import { phoneTooOld } from "../../../../../packages/shared/server-api";
import type { MobilePlatform } from "../platform";

/** the App Store's numeric id for the iPhone app */
const IOS_APP_STORE_ID = "6834725640";
export const ANDROID_APP_URL = RELEASES_PAGE;

export function storeUrl(kind: MobilePlatform["kind"]): string {
  if (kind === "ios") return `https://apps.apple.com/app/id${IOS_APP_STORE_ID}`;
  return RELEASES_PAGE;
}

export type PlaceCompat = "ok" | "phone_old";

export function usePlaceCompat(connection: string | null): PlaceCompat {
  const [compat, setCompat] = useState<PlaceCompat>("ok");
  useEffect(() => {
    setCompat("ok");
    if (!connection) return;
    let active = true;
    void fetch("/.well-known/tako/environment", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((descriptor) => { if (active) setCompat(phoneTooOld(descriptor) ? "phone_old" : "ok"); }, () => {});
    return () => { active = false; };
  }, [connection]);
  return compat;
}

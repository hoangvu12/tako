import type { LocaleKey } from "@/locales";
import type { PlaceCompat } from "./connection/phone-update";

/** What the home says when the chats didn't load: an app too old for its place is asked to update, a place too old for
 * the app says so and keeps trying, anything else is the plain failure with Try again. */
export function loadFailedCard(compat: PlaceCompat, offline: boolean): { title: LocaleKey; body: LocaleKey; action: "update" | "retry" } {
  if (compat === "phone_old") return { title: "mobile.home.updateTitle", body: "mobile.home.updateBody", action: "update" };
  if (compat === "place_old") return { title: "mobile.home.placeOldTitle", body: "mobile.home.placeOldBody", action: "retry" };
  return { title: "mobile.home.loadFailedTitle", body: offline ? "mobile.home.loadFailedOffline" : "mobile.home.loadFailedBody", action: "retry" };
}

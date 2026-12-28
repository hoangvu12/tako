import { useServerDescription } from "@/state/server-data/updates";
import { RELEASES_PAGE } from "../../../../../packages/shared/release-notes";
import { phoneTooOld } from "../../../../../packages/shared/server-api";

export const ANDROID_APP_URL = RELEASES_PAGE;

export type PlaceCompat = "ok" | "phone_old";

export function usePlaceCompat(connection: string | null): PlaceCompat {
  const { value: description } = useServerDescription(connection !== null);
  return phoneTooOld(description) ? "phone_old" : "ok";
}

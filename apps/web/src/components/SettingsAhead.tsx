import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useBotDesktops } from "@/state/server-data/bot-desktops";
import { useAddedComputers } from "@/state/server-data/computers";
import { useHome, useWaitsForAYes } from "@/state/server-data/home";
import { useInstantEvents } from "@/state/server-data/instant-events";
import { usePhones } from "@/state/server-data/phones";
import { usePublicAddress, useSignedInBrowsers } from "@/state/server-data/signed-in-browsers";

export function SettingsAhead() {
  useAddedComputers();
  useBotDesktops();
  useInstantEvents();
  useWaitsForAYes(useHome());
  usePhones();
  const mayPair = useOwnerOrAdmin() === true;
  useSignedInBrowsers(mayPair);
  usePublicAddress(mayPair);
  return null;
}

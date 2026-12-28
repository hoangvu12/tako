import { useBotDesktops } from "@/state/server-data/bot-desktops";
import { useAddedComputers } from "@/state/server-data/computers";
import { useHome, useWaitsForAYes } from "@/state/server-data/home";
import { useInstantEvents } from "@/state/server-data/instant-events";

export function ComputerPageAhead() {
  useAddedComputers();
  useBotDesktops();
  useInstantEvents();
  useWaitsForAYes(useHome());
  return null;
}

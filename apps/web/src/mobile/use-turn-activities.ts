import type { AppState, Bot } from "@/state/store";
import type { MobilePlatform } from "./platform";

const nothing = () => {};

export function useTurnActivities(_platform: MobilePlatform, _state: AppState): (bot: Bot) => void {
  return nothing;
}

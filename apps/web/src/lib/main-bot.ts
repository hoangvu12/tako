import { mainBotOf } from "../../../../packages/shared/check-in";
import { useStore, type Bot } from "@/state/store";

export function useMainBot(): Bot | undefined {
  const { state } = useStore();
  return mainBotOf(state.bots, state.config?.mainBotId);
}

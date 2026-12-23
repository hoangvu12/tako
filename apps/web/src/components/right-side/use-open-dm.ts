import { useCallback } from "react";
import type { DmPlace } from "@/lib/event-of";
import { useStore } from "@/state/store";

export function useOpenDm(): (dm: { botId: string; withBotId: string; at?: DmPlace }) => void {
  const { dispatch } = useStore();
  return useCallback((dm) => dispatch({ type: "openDm", ...dm }), [dispatch]);
}

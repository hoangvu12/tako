import { closeCanvas, useOpenCanvas } from "@/components/designs/open-canvas";
import { useStore } from "@/state/store";

export function useBotPanel() {
  const { state, dispatch } = useStore();
  const covered = useOpenCanvas()?.phase === "open";
  return {
    shown: state.settingsOpen && !covered,
    toggle: () => {
      if (covered && state.settingsOpen) closeCanvas();
      else dispatch({ type: "toggleSettings", open: !state.settingsOpen });
    },
  };
}

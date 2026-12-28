import { useSideFit } from "@/components/organisms/right-side/use-side-fit";
import { useStore } from "@/state/store";

export function useBotPanel() {
  const { state, dispatch } = useStore();
  const { shown } = useSideFit(state.selectedId);
  if (!state.rightSide) return { shown: state.settingsOpen, toggle: () => dispatch({ type: "toggleSettings", open: !state.settingsOpen }) };
  return { shown, toggle: () => dispatch({ type: shown ? "closeSide" : "showSide" }) };
}

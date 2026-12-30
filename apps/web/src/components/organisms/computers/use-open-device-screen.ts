import { useStore } from "@/state/store";
import { loadWhenServed } from "@/lib/stale-chunks";

export function useOpenDeviceScreen() {
  const { dispatch } = useStore();
  return ({ id, name }: { id: string; name: string }) => {
    dispatch({ type: "openTab", tab: { kind: "screen", deviceId: id, name } });
    void loadWhenServed(() => import("./screen-stream")).then(({ deviceScreen }) => {
      const screen = deviceScreen(id);
      if (!screen.read().watching) screen.watch();
    });
  };
}

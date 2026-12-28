import { useStore } from "@/state/store";

export function useOpenDeviceScreen() {
  const { dispatch } = useStore();
  return ({ id, name }: { id: string; name: string }) => {
    dispatch({ type: "openTab", tab: { kind: "screen", deviceId: id, name } });
    void import("./screen-stream").then(({ deviceScreen }) => {
      const screen = deviceScreen(id);
      if (!screen.read().watching) screen.watch();
    });
  };
}

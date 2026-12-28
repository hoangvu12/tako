import { useStore } from "@/state/store";
import { OwnServerSetup } from "@/components/organisms/computers/PlaceSetup";

export function AddOwnServerPage() {
  const { dispatch } = useStore();
  return <div data-settings-block="add-place-server" className="contents"><OwnServerSetup inline onClose={() => dispatch({ type: "toggleAppSettings", open: false })} /></div>;
}

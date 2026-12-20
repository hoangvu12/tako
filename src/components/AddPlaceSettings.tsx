import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { NavRow, useSubPage } from "./ListRows";
import { OwnServerSetup } from "./PlaceSetup";
import { SettingsRows } from "./SettingsPrimitives";
import { ADD_PLACE_PAGE, PLACE_SERVER_PAGE } from "./settings-page-ids";
import { Server } from "../icons";

export const isAddPlacePage = (at: string | undefined) => at === ADD_PLACE_PAGE || at === PLACE_SERVER_PAGE;

export function AddPlacePage() {
  const sub = useSubPage();
  const { dispatch } = useStore();
  const close = () => dispatch({ type: "toggleAppSettings", open: false });
  if (sub.at === PLACE_SERVER_PAGE) return <div data-settings-block="add-place-server" className="contents"><OwnServerSetup inline onClose={close} /></div>;
  return (
    <div data-settings-block="add-place" className="flex flex-col gap-5">
      <SettingsRows>
        <NavRow data-settings-open="add-own-server" icon={Server} title={t("placeSetup.server")} hint={t("placeSetup.serverSub")}
          onClick={() => sub.open(PLACE_SERVER_PAGE, t("placeSetup.server"))} />
      </SettingsRows>
    </div>
  );
}

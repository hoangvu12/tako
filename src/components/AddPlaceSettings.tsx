import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { NavRow, useSubPage } from "./ListRows";
import { InstallSetup, ServerWays, WaySetup, wayOf } from "./PlaceSetup";
import { SettingsRows } from "./SettingsPrimitives";
import { ADD_PLACE_PAGE, PLACE_INSTALL_PAGE, PLACE_SERVER_PAGE, PLACE_WAY_PAGE } from "./settings-page-ids";
import { Server } from "../icons";

export const isAddPlacePage = (at: string | undefined) => at === ADD_PLACE_PAGE || at === PLACE_SERVER_PAGE || at === PLACE_INSTALL_PAGE || Boolean(at?.startsWith(PLACE_WAY_PAGE));

/** Settings → Computer → add a place: a server of one's own, and that server's whole guided setup on the pages after it. */
export function AddPlacePage() {
  const sub = useSubPage();
  const { dispatch } = useStore();
  const close = () => dispatch({ type: "toggleAppSettings", open: false });
  const way = sub.at?.startsWith(PLACE_WAY_PAGE) ? wayOf(sub.at.slice(PLACE_WAY_PAGE.length)) : undefined;
  if (sub.at === PLACE_INSTALL_PAGE) return <div data-settings-block="add-place-install" className="contents"><InstallSetup onClose={close} /></div>;
  if (way) return <div data-settings-block="add-place-way" className="contents"><WaySetup key={way.key} way={way} onClose={close} /></div>;
  if (sub.at === PLACE_SERVER_PAGE) {
    return (
      <div data-settings-block="add-place-server" className="flex flex-col gap-4">
        <ServerWays onPick={(key) => (key === "relay" ? sub.open(PLACE_INSTALL_PAGE, t("placeSetup.relay")) : sub.open(`${PLACE_WAY_PAGE}${key}`, t(wayOf(key)!.title)))} />
      </div>
    );
  }
  return (
    <div data-settings-block="add-place" className="flex flex-col gap-5">
      <SettingsRows>
        <NavRow data-settings-open="add-own-server" icon={Server} title={t("placeSetup.server")} hint={t("placeSetup.serverSub")}
          onClick={() => sub.open(PLACE_SERVER_PAGE, t("placeSetup.server"))} />
      </SettingsRows>
    </div>
  );
}

import { useState } from "react";
import type { PlaceColorOutcome, PlaceSwatch } from "../../../desktop/place-look.mjs";
import { t } from "@/lib/i18n";
import { choosePlaceColor, usePlaceLook } from "@/lib/place-look";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useStore } from "@/state/store";
import { PlacePicture } from "./PlacePicture";
import { SettingRow } from "./SettingsPrimitives";
import { SwatchRadios } from "./SwatchRadios";

/** The sidebar's look, as two rows of Settings: its colour, in the six swatches, and its picture, kept on the place's own
 * server for everyone there. Both start plain. A browser knows no colour, only the picture. */
export function PlaceLookRows() {
  const look = usePlaceLook();
  const { state } = useStore();
  const admin = useOwnerOrAdmin() === true;
  const computer = window.duskDesktop?.app?.ownPage === true;
  const [pending, setPending] = useState<PlaceSwatch | null>(null);
  const [outcome, setOutcome] = useState<PlaceColorOutcome | null>(null);
  const choose = (swatch: PlaceSwatch) => {
    if (!look || pending || swatch === look.swatch) return;
    setPending(swatch); setOutcome(null);
    void choosePlaceColor(swatch).then((answer) => { setPending(null); setOutcome(answer); });
  };
  return <>
    {look && <div data-place-look>
      <SettingRow title={t("placeLook.sidebarColor")}
        message={outcome === "failed" ? <p role="alert" className="text-danger">{t("placeLook.failed")}</p> : undefined}>
        <SwatchRadios value={pending ?? look.swatch} onChange={choose} label={computer ? t("placeLook.sidebarColor") : t("placeLook.aria", { name: look.name })} />
      </SettingRow>
    </div>}
    <PlacePicture banner={state.config?.workspaceBanner ?? null} canChange={admin} />
  </>;
}

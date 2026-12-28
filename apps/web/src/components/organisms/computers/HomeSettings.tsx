import { useState } from "react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useDevices } from "@/state/server-data/devices";
import { useHomeAsSaved, useHomeView, useWaitsForAYes } from "@/state/server-data/home";
import { useInstantEvents } from "@/state/server-data/instant-events";
import { changeHome } from "./BotDeviceMove";
import { InstantEventsRows } from "./InstantEventsRows";
import { NavRow, NoteRow, RowText, rowCls, SelectRow } from "@/components/molecules/ListRows";
import { SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { ListNotRefreshed, UntilListed } from "@/components/molecules/UntilListed";

const NONE = "none";

export function HomeGroup() {
  const listed = useHomeView(), view = listed.value;
  const instant = useInstantEvents();
  const devices = useDevices().value?.devices ?? view?.devices;
  const waits = useWaitsForAYes(view?.home);
  const homeAsSaved = useHomeAsSaved();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const notRefreshed = <ListNotRefreshed of={listed.failed ? listed : instant} />;
  if (devices && devices.length < 2) return (
    <SettingsGroup label={t("settings.instant.group")} block="instant-events" actions={notRefreshed}>
      <SettingsRows><InstantEventsRows homeName={devices[0]!.name} /></SettingsRows>
    </SettingsGroup>
  );
  const homeName = devices?.find((device) => device.id === view?.home)?.name;
  async function pick(home: string) {
    if (home === NONE || saving) return;
    setSaving(true);
    setError(null);
    try {
      if (await changeHome(devices!.find((device) => device.id === home)!)) await homeAsSaved();
    } catch (e) {
      setError(t("settings.home.saveError", { error: friendlyError(e) }));
    } finally {
      setSaving(false);
    }
  }

  const options = view ? [
    ...(view.home ? [] : [{ value: NONE, label: t("settings.home.none"), disabled: true }]),
    ...view.devices.map((device) => ({ value: device.id, label: device.name, disabled: !device.online })),
  ] : [];
  return (
    <SettingsGroup label={t("settings.home.title")} hint={t("settings.home.hint")} block="home" actions={notRefreshed}>
      <SettingsRows>
        {!view && (listed.failed ? <UntilListed of={listed} /> : <div aria-busy="true" className={rowCls}><RowText title={t("settings.home.device")} /></div>)}
        {view && <SelectRow data-panel-row="home" title={t("settings.home.device")} hint={error && <span role="alert" className="text-danger">{error}</span>}
          value={view.home ?? NONE} options={options} disabled={saving} onChange={(home) => void pick(home)} />}
        {view?.home && waits && <NavRow data-panel-row="home-waits" title={t("settings.home.waits")} value={t("settings.home.review")} disabled={saving} onClick={() => void pick(view.home!)} />}
        {view?.home && !view.reachable && <NoteRow tone="warn">{t("settings.home.unreachable", { name: homeName ?? t("settings.home.unknown") })}</NoteRow>}
        <InstantEventsRows homeName={homeName ?? t("settings.home.unknown")} />
      </SettingsRows>
    </SettingsGroup>
  );
}

import { useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { useRereadOn } from "@/lib/list-changes";
import { friendlyError } from "@/lib/plain-error";
import { api } from "@/state/store";
import type { HomeView } from "../../../../packages/shared/home";
import type { HomePlan } from "../../../../packages/shared/device-move";
import { changeHome } from "./BotDeviceMove";
import { InstantEventsRows } from "./InstantEventsRows";
import { NavRow, NoteRow, SelectRow } from "./ListRows";
import { SettingsGroup, SettingsRows } from "./SettingsPrimitives";

const POLL_MS = 3_000;
const NONE = "none";

export function HomeGroup() {
  const [view, setView] = useState<HomeView | null>(null);
  const [saving, setSaving] = useState(false);
  const [waits, setWaits] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => void api<HomeView>("/api/home", { background: true }).then((next) => { if (live) setView(next); }, () => {});
    read();
    const timer = setInterval(read, POLL_MS);
    return () => { live = false; clearInterval(timer); };
  }, []);
  const chosen = view?.home;
  const [asked, setAsked] = useState(0);
  useRereadOn(["routine", "webhook", "waits"], () => setAsked((n) => n + 1));
  useEffect(() => {
    if (!chosen || saving) return;
    let live = true;
    void api<HomePlan>(`/api/home/plan?home=${chosen}`, { background: true }).then((plan) => { if (live) setWaits(Boolean(plan.confirm)); }, () => {});
    return () => { live = false; };
  }, [chosen, saving, asked]);
  if (!view) return null;

  const { home: currentHome, devices } = view;
  if (devices.length < 2) return (
    <SettingsGroup label={t("settings.instant.group")} block="instant-events">
      <SettingsRows><InstantEventsRows homeName={devices[0]!.name} /></SettingsRows>
    </SettingsGroup>
  );
  const homeName = devices.find((device) => device.id === currentHome)?.name;
  async function pick(home: string) {
    if (home === NONE || saving) return;
    setSaving(true);
    setError(null);
    try {
      const changed = await changeHome(devices.find((device) => device.id === home)!);
      if (changed) setView(changed);
    } catch (e) {
      setError(t("settings.home.saveError", { error: friendlyError(e) }));
    } finally {
      setSaving(false);
    }
  }

  const options = [
    ...(view.home ? [] : [{ value: NONE, label: t("settings.home.none"), disabled: true }]),
    ...view.devices.map((device) => ({ value: device.id, label: device.name, disabled: !device.online })),
  ];
  return (
    <SettingsGroup label={t("settings.home.title")} hint={t("settings.home.hint")} block="home">
      <SettingsRows>
        <SelectRow data-panel-row="home" title={t("settings.home.device")} value={view.home ?? NONE} options={options} disabled={saving} onChange={(home) => void pick(home)} />
        {view.home && waits && <NavRow data-panel-row="home-waits" title={t("settings.home.waits")} value={t("settings.home.review")} disabled={saving} onClick={() => void pick(view.home!)} />}
        {view.home && !view.reachable && <NoteRow tone="warn">{t("settings.home.unreachable", { name: homeName ?? t("settings.home.unknown") })}</NoteRow>}
        {error && <NoteRow tone="danger">{error}</NoteRow>}
        <InstantEventsRows homeName={homeName ?? t("settings.home.unknown")} />
      </SettingsRows>
    </SettingsGroup>
  );
}

import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { Switch } from "@/components/atoms/Switch";
import { SettingRow } from "@/components/molecules/SettingsPrimitives";

type AppMenuEntry = { available: boolean; on: boolean };

export function AppMenuEntryRow() {
  const bridge = window.takoDesktop?.appMenuEntry;
  const [state, setState] = useState<AppMenuEntry | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void bridge?.state().then((next) => { if (alive) setState(next); }).catch(() => {});
    return () => { alive = false; };
  }, [bridge]);
  if (!bridge || !state?.available) return null;
  const set = (on: boolean) => {
    setFailed(false);
    return bridge.set(on).then(setState, () => setFailed(true));
  };
  return <SettingRow icon="laptop" title={t("settings.appMenuEntry.title")} subtitle={t("settings.appMenuEntry.subtitle")}
    message={failed ? <span role="alert" className="text-danger">{t("settings.appMenuEntry.failed")}</span> : undefined}>
    <Switch checked={state.on} aria-label={t("settings.appMenuEntry.title")} onCheckedChange={set} />
  </SettingRow>;
}

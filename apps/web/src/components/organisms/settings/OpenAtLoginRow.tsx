import { useEffect, useState } from "react";
import { t, tOptional } from "@/lib/i18n";
import { Switch } from "@/components/atoms/Switch";
import { SettingRow } from "@/components/molecules/SettingsPrimitives";

type OpenAtLogin = { available: boolean; on: boolean };

export function OpenAtLoginRow() {
  const bridge = window.takoDesktop?.openAtLogin;
  const [state, setState] = useState<OpenAtLogin | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void bridge?.state().then((next) => { if (alive) setState(next); }).catch(() => {});
    const stop = bridge?.onChanged?.(setState);
    return () => { alive = false; stop?.(); };
  }, [bridge]);
  if (!bridge || !state?.available) return null;
  const set = (on: boolean) => {
    setFailed(false);
    return bridge.set(on).then(setState, () => setFailed(true));
  };
  return <SettingRow icon="clock" title={t("settings.openAtLogin.title")} subtitle={tOptional("settings.docs.openAtLogin.hint")}
    message={failed ? <span role="alert" className="text-danger">{t("settings.openAtLogin.failed")}</span> : undefined}>
    <Switch checked={state.on} aria-label={t("settings.openAtLogin.title")} onCheckedChange={set} />
  </SettingRow>;
}

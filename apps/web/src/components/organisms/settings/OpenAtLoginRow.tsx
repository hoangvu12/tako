import { useEffect, useState } from "react";
import { t, tOptional } from "@/lib/i18n";
import { Switch } from "@/components/atoms/Switch";
import { ItemRow } from "@/components/molecules/Row";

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
  return <ItemRow icon="clock" title={t("settings.openAtLogin.title")} hint={tOptional("settings.docs.openAtLogin.hint")}
    error={failed && t("settings.openAtLogin.failed")}>
    <Switch checked={state.on} aria-label={t("settings.openAtLogin.title")} onCheckedChange={set} />
  </ItemRow>;
}

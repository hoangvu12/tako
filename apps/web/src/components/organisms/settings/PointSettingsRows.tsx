import { useEffect, useState } from "react";
import type { PointKeyId, PointShortcutState } from "../../../../../desktop/point/point-shortcut.mjs";
import { t } from "@/lib/i18n";
import { Switch } from "@/components/atoms/Switch";
import { SettingRow } from "@/components/molecules/SettingsPrimitives";
import { Dropdown } from "@/components/molecules/Dropdown";

export function PointSettingsRows() {
  const bridge = window.takoDesktop?.point;
  const [state, setState] = useState<PointShortcutState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void bridge?.shortcut().then((next) => { if (live) setState(next); }).catch(() => {});
    return () => { live = false; };
  }, [bridge]);
  if (!bridge || !state?.available) return null;
  const change = (next: { enabled?: boolean; key?: PointKeyId }) => {
    setBusy(true); setFailed(false);
    return bridge.setShortcut(next).then(setState, () => setFailed(true)).finally(() => setBusy(false));
  };
  const key = state.keys.find(({ id }) => id === state.key)?.label ?? "";
  return (
    <>
      <SettingRow icon="window-pointer-arrow" title={t("settings.point.title")} subtitle={t("settings.point.subtitle", { key })}
        message={failed ? <div role="alert" className="text-danger">{t("settings.talk.failed")}</div> : null}>
        <Switch checked={state.enabled} disabled={busy} aria-label={t("settings.point.title")} onCheckedChange={(enabled) => change({ enabled })} />
      </SettingRow>
      <SettingRow icon="keyboard" title={t("settings.s2.talk.key")} subtitle={state.enabled && state.taken ? t("settings.point.taken") : undefined}>
        <Dropdown
          data-settings-select="point-key"
          value={state.key}
          disabled={busy || !state.enabled}
          label={t("settings.point.keyAria")}
          options={state.keys.map(({ id, label }) => ({ value: id, label }))}
          onValueChange={(key) => change({ key })}
        />
      </SettingRow>
    </>
  );
}

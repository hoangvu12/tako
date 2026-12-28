import { useEffect, useState } from "react";
import type { PointKeyId, PointShortcutState } from "../../../../../desktop/point/point-shortcut.mjs";
import { t } from "@/lib/i18n";
import { SettingsSelect } from "@/components/atoms/SettingsSelect";
import { SettingRow, Switch } from "@/components/molecules/SettingsPrimitives";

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
    void bridge.setShortcut(next).then(setState, () => setFailed(true)).finally(() => setBusy(false));
  };
  const key = state.keys.find(({ id }) => id === state.key)?.label ?? "";
  return (
    <>
      <SettingRow icon="window-pointer-arrow" title={t("settings.point.title")} subtitle={t("settings.point.subtitle", { key })}
        message={failed ? <div role="alert" className="text-danger">{t("settings.talk.failed")}</div> : null}>
        <Switch checked={state.enabled} disabled={busy} aria-label={t("settings.point.title")} onClick={() => change({ enabled: !state.enabled })} />
      </SettingRow>
      <SettingRow icon="keyboard" title={t("settings.s2.talk.key")} subtitle={state.enabled && state.taken ? t("settings.point.taken") : undefined}>
        <SettingsSelect
          data-settings-select="point-key"
          value={state.key}
          disabled={busy || !state.enabled}
          aria-label={t("settings.point.keyAria")}
          onChange={(event) => change({ key: state.keys.find(({ id }) => id === event.target.value)?.id })}
        >
          {state.keys.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </SettingsSelect>
      </SettingRow>
    </>
  );
}

import { useEffect, useState } from "react";
import type { TalkKeyId, TalkShortcutState } from "../../../../../desktop/talk-shortcut.mjs";
import { t } from "@/lib/i18n";
import { Switch } from "@/components/atoms/Switch";
import { SettingRow } from "@/components/molecules/SettingsPrimitives";
import { Dropdown } from "@/components/molecules/Dropdown";

export function TalkShortcutRow() {
  const bridge = window.takoDesktop?.talkShortcut;
  const [state, setState] = useState<TalkShortcutState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void bridge?.state().then((next) => { if (live) setState(next); }).catch(() => {});
    return () => { live = false; };
  }, [bridge]);
  if (!bridge || !state?.available) return null;
  const label = state.keys.find((key) => key.id === state.key)?.label ?? "";
  const change = (next: { enabled?: boolean; key?: TalkKeyId }) => {
    setBusy(true); setFailed(false);
    return bridge.set(next).then(setState, () => setFailed(true)).finally(() => setBusy(false));
  };
  const problem = failed ? t("settings.talk.failed") : state.enabled && state.taken ? t("settings.talk.taken", { key: label }) : null;
  return (
    <>
      <SettingRow icon="mic" title={t("settings.talk.title")} subtitle={t("settings.s2.talk.subtitle", { key: label })}
        message={problem ? <div role="alert" className="text-danger">{problem}</div> : null}>
        <Switch checked={state.enabled} disabled={busy} aria-label={t("settings.talk.aria")} onCheckedChange={(enabled) => change({ enabled })} />
      </SettingRow>
      <SettingRow icon="keyboard" title={t("settings.s2.talk.key")}>
        <Dropdown
          data-settings-select="talk-key"
          value={state.key}
          disabled={busy || !state.enabled}
          label={t("settings.talk.keyAria")}
          options={state.keys.map((key) => ({ value: key.id, label: key.label }))}
          onValueChange={(key) => change({ key })}
        />
      </SettingRow>
    </>
  );
}

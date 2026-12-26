import { useEffect, useState } from "react";
import { SPOKEN_PROGRESS, spokenProgressOf } from "../../../../packages/shared/spoken-progress";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { SettingRow } from "./SettingsPrimitives";
import { SettingsSelect } from "./SettingsSelect";
import { phoneApp } from "@/lib/store-app";

export function SpokenProgressRow() {
  const { state, dispatch } = useStore();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const stored = state.config?.spokenProgress;
  const saved = spokenProgressOf(stored);
  useEffect(() => { if (pending === saved) setPending(null); }, [pending, saved]);
  // an older server keeps no such setting, and its calls speak the human lines
  if (stored === undefined) return null;
  const save = async (value: string) => {
    setPending(spokenProgressOf(value));
    setError("");
    try {
      const config: ConfigStatus = await api("/api/config", { method: "PATCH", body: JSON.stringify({ spokenProgress: spokenProgressOf(value) }) });
      dispatch({ type: "configStatus", config });
    } catch (cause) {
      setPending(null);
      setError(friendlyError(cause, t("settings.voice.progressFailed")));
    }
  };
  return (
    <SettingRow title={t(phoneApp() ? "settings.voice.progressShort" : "settings.voice.progress")} message={error ? <p role="alert" className="text-danger">{error}</p> : null}>
      <SettingsSelect
        data-settings-select="voice-spoken-progress"
        aria-label={t("settings.voice.progress")}
        value={pending ?? saved}
        options={SPOKEN_PROGRESS.map((mode) => ({ value: mode, label: t(`settings.voice.progress.${mode}`) }))}
        onChange={(event) => void save(event.target.value)}
      />
    </SettingRow>
  );
}

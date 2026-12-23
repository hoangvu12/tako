import { useState } from "react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { canSaveLogs, saveLogs } from "@/lib/trail";
import { SettingRow } from "./SettingsPrimitives";
import { SteadyLabel } from "./ui/SteadyLabel";

/** Security: the file never holds credential values; apps/desktop/diagnostics.mjs redacts every line. */
export function SaveLogsRow() {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [problem, setProblem] = useState("");
  if (!canSaveLogs()) return null;
  const openLogsFolder = window.duskDesktop?.openLogsFolder;

  const save = async () => {
    setSaving(true);
    setSaved("");
    setProblem("");
    try {
      const path = await saveLogs();
      if (path) setSaved(t("settings.diagnostics.saved", { path }));
    } catch (error) {
      setProblem(friendlyError(error));
    } finally {
      setSaving(false);
    }
  };

  const openFolder = async (open: NonNullable<typeof openLogsFolder>) => {
    setProblem("");
    try {
      const { opened, folder } = await open();
      if (!opened) setProblem(t("settings.diagnostics.openFailed", { folder }));
    } catch (error) {
      setProblem(friendlyError(error));
    }
  };

  return (
    <SettingRow
      title={t("settings.logs.save")}
      subtitle={t("settings.logs.hint")}
      message={problem ? <span role="alert" className="block break-all text-danger">{problem}</span>
        : saved && <span role="status" className="block break-all text-ink-secondary">{saved}</span>}
    >
      <div className="flex flex-wrap gap-2">
        {openLogsFolder && <button type="button" onClick={() => void openFolder(openLogsFolder)} className="ui-button">{t("settings.diagnostics.openLogs")}</button>}
        <button type="button" onClick={() => void save()} disabled={saving} aria-label={t("settings.logs.save")} className="ui-button">
          <SteadyLabel words={[t("settings.logs.saveButton"), t("placeLook.imageSaving")]}>{t(saving ? "placeLook.imageSaving" : "settings.logs.saveButton")}</SteadyLabel>
        </button>
      </div>
    </SettingRow>
  );
}

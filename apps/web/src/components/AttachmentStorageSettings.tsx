import { useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { useLoadedState } from "@/lib/spend";
import { NoteRow } from "./ListRows";
import { SettingRow } from "./SettingsPrimitives";
import { LoadFailedRow } from "./usage/LoadFailedRow";
import { friendlyError } from "@/lib/plain-error";

interface Usage { usedBytes: number; maxBytes: number }
interface Cleared extends Usage { removed: number; freedBytes: number; failed: number }

/** Whole MB, or KB below one MB so a small store or a small clear never reads as "0 MB". */
const size = (bytes: number) => bytes === 0 || bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${Math.ceil(bytes / 1024)} KB`;

export function AttachmentStorageSettings() {
  const { value: found, failed, retry } = useLoadedState<Usage>(() => api("/api/attachment-storage"), null);
  const [left, setLeft] = useState<Usage | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [result, setResult] = useState<{ kind: "success" | "error"; message: string } | null>(null);

  const usage = left ?? found;
  if (!usage) return failed ? <LoadFailedRow text={t("common.loadFailed")} onRetry={retry} /> : <NoteRow>{t("common.checking")}</NoteRow>;

  const clear = async () => {
    setClearing(true);
    setResult(null);
    try {
      const body = await api("/api/attachment-storage", { method: "POST" }) as Cleared;
      setLeft(body);
      const cleared = t("settings.attachments.cleared", { count: body.removed, freed: size(body.freedBytes) });
      setResult(body.failed > 0
        ? { kind: "error", message: `${cleared} ${t("settings.attachments.failed", { count: body.failed })}` }
        : { kind: "success", message: cleared });
    } catch (error) {
      setResult({ kind: "error", message: friendlyError(error) });
    } finally {
      setClearing(false);
      setConfirming(false);
    }
  };

  return (
    <SettingRow
      title={t("settings.attachments.title")}
      subtitle={<>
        <span data-attachments-used className="block">{t("settings.attachments.used", { used: size(usage.usedBytes), max: size(usage.maxBytes) })}</span>
        <span className="block">{t(confirming ? "settings.attachments.confirmText" : "settings.attachments.help")}</span>
      </>}
      message={result && <span role={result.kind === "error" ? "alert" : "status"} className={cn("block", result.kind === "error" ? "text-danger" : "text-ink-secondary")}>
        {result.message}
      </span>}
    >
      <div className="flex flex-wrap gap-2">
        {confirming ? <>
          <button type="button" onClick={() => setConfirming(false)} disabled={clearing} className="ui-button">{t("settings.attachments.cancel")}</button>
          <button type="button" onClick={() => void clear()} disabled={clearing} className="ui-button ui-button-danger">
            {clearing ? t("settings.attachments.clearing") : t("settings.attachments.confirm")}
          </button>
        </> : <button type="button" onClick={() => { setResult(null); setConfirming(true); }} className="ui-button">{t("settings.attachments.clear")}</button>}
      </div>
    </SettingRow>
  );
}

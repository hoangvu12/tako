import { useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useAttachmentStorage, useClearAttachments } from "@/state/server-data/storage";
import { NotRefreshed } from "@/components/molecules/NotRefreshed";
import { SettingRow } from "@/components/molecules/SettingsPrimitives";
import { LoadFailedRow } from "@/components/molecules/LoadFailedRow";
import { friendlyError } from "@/lib/plain-error";

const size = (bytes: number) => bytes === 0 || bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${Math.ceil(bytes / 1024)} KB`;

export function AttachmentStorageSettings() {
  const storage = useAttachmentStorage(), usage = storage.value;
  const { isClearing, clear: clearAll } = useClearAttachments();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ kind: "success" | "error"; message: string } | null>(null);

  if (!usage && storage.failed) return <LoadFailedRow text={t("common.loadFailed")} onRetry={() => void storage.askAgain()} />;

  const clear = async () => {
    setResult(null);
    try {
      const body = await clearAll();
      const cleared = t("settings.attachments.cleared", { count: body.removed, freed: size(body.freedBytes) });
      setResult(body.failed > 0
        ? { kind: "error", message: `${cleared} ${t("settings.attachments.failed", { count: body.failed })}` }
        : { kind: "success", message: cleared });
    } catch (error) {
      setResult({ kind: "error", message: friendlyError(error) });
    } finally {
      setConfirming(false);
    }
  };

  return (
    <SettingRow
      title={usage ? t("settings.attachments.used", { used: size(usage.usedBytes), max: size(usage.maxBytes) }) : t("common.checking")}
      subtitle={confirming ? `${t("settings.attachments.stays")} ${t("settings.attachments.confirmText")}` : t("settings.attachments.help")}
      message={result && <span role={result.kind === "error" ? "alert" : "status"} className={cn("block", result.kind === "error" ? "text-danger" : "text-ink-secondary")}>
        {result.message}
      </span>}
    >
      <div className="flex flex-wrap items-center gap-2">
        <NotRefreshed of={storage} />
        {confirming ? <>
          <button type="button" onClick={() => setConfirming(false)} disabled={isClearing} className="ui-button">{t("settings.attachments.cancel")}</button>
          <button type="button" onClick={() => void clear()} disabled={isClearing} className="ui-button ui-button-danger">
            {isClearing ? t("settings.attachments.clearing") : t("settings.attachments.confirm")}
          </button>
        </> : <button type="button" disabled={!usage} onClick={() => { setResult(null); setConfirming(true); }} className="ui-button">{t("settings.attachments.clear")}</button>}
      </div>
    </SettingRow>
  );
}

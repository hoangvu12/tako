import { useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useAttachmentStorage, useClearAttachments } from "@/state/server-data/storage";
import { Button } from "@/components/atoms/Button";
import { ItemRow } from "@/components/molecules/Row";
import { friendlyError } from "@/lib/plain-error";
import { LoadFailed, NotRefreshed } from "@/components/molecules/LoadFailed";

const size = (bytes: number) => bytes === 0 || bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${Math.ceil(bytes / 1024)} KB`;

export function AttachmentStorageSettings() {
  const storage = useAttachmentStorage(), usage = storage.value;
  const { isClearing, clear: clearAll } = useClearAttachments();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ kind: "success" | "error"; message: string } | null>(null);

  if (!usage && storage.failed) return <LoadFailed askAgain={storage.askAgain} />;

  const clear = async () => {
    setResult(null);
    await clearAll().then(({ removed, freedBytes, failed }) => {
      const cleared = t("settings.attachments.cleared", { count: removed, freed: size(freedBytes) });
      setResult(failed > 0
        ? { kind: "error", message: `${cleared} ${t("settings.attachments.failed", { count: failed })}` }
        : { kind: "success", message: cleared });
    }, (error: unknown) => setResult({ kind: "error", message: friendlyError(error) })).finally(() => setConfirming(false));
  };

  return (
    <ItemRow
      title={usage ? t("settings.attachments.used", { used: size(usage.usedBytes), max: size(usage.maxBytes) }) : t("common.checking")}
      hint={confirming ? `${t("settings.attachments.stays")} ${t("settings.attachments.confirmText")}` : t("settings.attachments.help")}
      message={result && <span role={result.kind === "error" ? "alert" : "status"} className={cn("block", result.kind === "error" ? "text-danger" : "text-ink-secondary")}>
        {result.message}
      </span>}
    >
      <div className="flex flex-wrap items-center gap-2">
        <NotRefreshed of={storage} />
        {confirming ? <>
          <Button size="row" disabled={isClearing} onClick={() => setConfirming(false)}>{t("settings.attachments.cancel")}</Button>
          <Button size="row" look="danger" busy={isClearing} busyLabel={t("settings.attachments.clearing")} onClick={() => void clear()}>{t("settings.attachments.confirm")}</Button>
        </> : <Button size="row" disabled={!usage} onClick={() => { setResult(null); setConfirming(true); }}>{t("settings.attachments.clear")}</Button>}
      </div>
    </ItemRow>
  );
}

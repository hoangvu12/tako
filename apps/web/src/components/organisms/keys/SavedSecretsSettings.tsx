import { useState } from "react";

import type { SavedSecretSummary } from "../../../../../../packages/shared/saved-secrets";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Removals } from "@/state/server-data/removals";
import { DialogPane, GrokDialog, mdSecondaryCls } from "@/components/molecules/GrokDialog";

// Security: nothing here ever holds a value, which no route returns. A saved secret is only ever removed.

export function SavedSecretDialog({ secret, hint, removals, onClose }: { secret: SavedSecretSummary; hint: string; removals: Removals; onClose: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const failed = removals.failed(secret.id);
  const remove = async () => {
    if (!confirming) { setConfirming(true); return; }
    if (await removals.remove(secret.id)) onClose();
  };
  return (
    <DialogPane.Provider value={false}>
      <GrokDialog data-panel-modal="saved-secret" title={secret.label} description={t("settings.secrets.footnote")} onClose={onClose}>
        <p className="m-0 px-2.5 text-[13px] leading-[18px] text-ink-secondary" dir="auto">{hint}</p>
        <div className="mt-3 flex justify-start">
          <button type="button" disabled={removals.busy(secret.id)} onClick={() => void remove()}
            aria-label={confirming ? t("settings.secrets.removeConfirm") : t("settings.secrets.removeFor", { label: secret.label })}
            className={cn(mdSecondaryCls, confirming && "bg-danger text-danger-ink enabled:hover:bg-danger")}>
            {confirming ? t("settings.secrets.removeConfirm") : t("settings.secrets.remove")}
          </button>
        </div>
        {failed && <p role="alert" className="m-0 mt-2 px-2.5 text-[12px] leading-4 text-danger">{failed}</p>}
      </GrokDialog>
    </DialogPane.Provider>
  );
}

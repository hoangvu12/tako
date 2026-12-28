import { useState } from "react";

import type { SavedSecretSummary } from "../../../../../../packages/shared/saved-secrets";
import { t } from "@/lib/i18n";
import type { Removals } from "@/state/server-data/removals";
import { Button } from "@/components/atoms/Button";
import { Dialog } from "@/components/molecules/Dialog";
import { DRAWER_STUCK_ACTIONS } from "@/components/molecules/drawer-look";
import { cn } from "@/lib/cn";

// Security: nothing here ever holds a value, which no route returns. A saved secret is only ever removed.

export function SavedSecretDialog({ secret, hint, removals, onClose }: { secret: SavedSecretSummary; hint: string; removals: Removals; onClose: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const failed = removals.failed(secret.id);
  const remove = async () => {
    if (!confirming) { setConfirming(true); return; }
    if (await removals.remove(secret.id)) onClose();
  };
  return (
    <Dialog data-panel-modal="saved-secret" title={secret.label} description={t("settings.secrets.footnote")} onClose={onClose}>
      <p className="m-0 px-2.5 text-label text-ink-secondary drawer:px-1 drawer:text-lead" dir="auto">{hint}</p>
      <div className={cn("mt-3 flex justify-start", DRAWER_STUCK_ACTIONS)}>
          <Button look={confirming ? "danger" : "secondary"} busy={removals.busy(secret.id)} onClick={() => void remove()}
            aria-label={confirming ? t("settings.secrets.removeConfirm") : t("settings.secrets.removeFor", { label: secret.label })}>
          {confirming ? t("settings.secrets.removeConfirm") : t("settings.secrets.remove")}
          </Button>
      </div>
      {failed && <p role="alert" className="m-0 mt-2 px-2.5 text-small text-danger">{failed}</p>}
    </Dialog>
  );
}

import { useState } from "react";

import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { t } from "@/lib/i18n";
import { useDeviceApi } from "@/lib/other-device";
import { friendlyError } from "@/lib/plain-error";
import { useStore } from "@/state/store";
import { sayAboutTheModel } from "./use-save-model";

export interface AiToDisconnect { instanceId: string; provider: string }

export function DisconnectAi({ ai, onClose }: { ai: AiToDisconnect | null; onClose: () => void }) {
  const { refreshInstances } = useStore();
  const request = useDeviceApi();
  const [busy, setBusy] = useState(false);
  const name = ai?.provider ?? "";
  const disconnect = () => {
    if (!ai || busy) return;
    setBusy(true);
    void request(`/api/instances/${encodeURIComponent(ai.instanceId)}`, { method: "PATCH", body: JSON.stringify({ hidden: true }) })
      .then(() => {
        sayAboutTheModel(t("model.picker.disconnected", { name }));
        return refreshInstances().catch(() => {});
      }, (cause: unknown) => sayAboutTheModel(friendlyError(cause), "error"))
      .finally(() => {
        setBusy(false);
        onClose();
      });
  };
  return (
    <ConfirmDialog
      open={ai !== null}
      title={t("engines.disconnectTitle", { name })}
      body={t("engines.disconnectBody", { name })}
      tone="neutral"
      confirmLabel={t("engines.disconnect")}
      pending={busy}
      onCancel={() => { if (!busy) onClose(); }}
      onConfirm={disconnect}
    />
  );
}

import { useState, type ReactNode } from "react";
import { RefreshCw } from "@/icons";
import { useStore, type InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { Button } from "@/components/atoms/Button";
import { Problem } from "@/components/molecules/Problem";

export function engineReady(instance: InstanceInfo): boolean {
  if (instance.driverKind === "clineAgent") {
    return instance.snapshot.state === "available" && instance.snapshot.authenticated === true;
  }
  return instance.snapshot.state === "available" &&
    (instance.access === "custom" || instance.snapshot.authenticated !== false);
}

export function EngineCard({ instance, children }: { instance: InstanceInfo; children: ReactNode }) {
  return <div data-engine-card={instance.instanceId} className="flex min-w-0 flex-col gap-5">{children}</div>;
}

export function RefreshEngines({ onChecked }: { onChecked?: () => void } = {}) {
  const { refreshInstances } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  return <div>
    <Button size="row" look="quiet" icon={<RefreshCw aria-hidden="true" />} busy={busy} busyLabel={t("common.checking")} onClick={async () => {
      setBusy(true);
      setError(null);
      setChecked(false);
      try { await refreshInstances({ reportErrors: true }); setChecked(true); onChecked?.(); }
      catch (cause) { setError(friendlyError(cause)); }
      finally { setBusy(false); }
    }}>
      {t("engines.library.refresh")}
    </Button>
    <Problem at="inline" className="mt-1">{error && t("engineSetup.checkFailed", { reason: error })}</Problem>
    {checked && <p role="status" className="mt-1 text-note text-ink-secondary">{t("engineSetup.checked")}</p>}
  </div>;
}

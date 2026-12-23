import { useState, type ReactNode } from "react";
import { RefreshCw } from "../icons";
import { useStore, type InstanceInfo } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";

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
    <button type="button" disabled={busy} onClick={async () => {
      setBusy(true);
      setError(null);
      setChecked(false);
      try { await refreshInstances({ reportErrors: true }); setChecked(true); onChecked?.(); }
      catch (cause) { setError(friendlyError(cause)); }
      finally { setBusy(false); }
    }} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-2 text-[12px] font-medium text-ink-secondary hover:bg-control hover:text-ink focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50">
      <RefreshCw size={13} aria-hidden="true" className={cn(busy && "animate-spin")} />
      {busy ? t("common.checking") : t("engines.library.refresh")}
    </button>
    {error && <p role="alert" className="mt-1 text-[12px] text-danger">{t("engineSetup.checkFailed", { reason: error })}</p>}
    {checked && <p role="status" className="mt-1 text-[11px] text-ink-secondary">{t("engineSetup.checked")}</p>}
  </div>;
}

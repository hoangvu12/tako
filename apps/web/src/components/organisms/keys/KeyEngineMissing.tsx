import { useState } from "react";
import { TriangleAlert } from "@/icons";
import { useStore, type InstanceInfo } from "@/state/store";
import { installsHere } from "@/state/engine-install";
import { useDeviceApi } from "@/lib/other-device";
import { installFailedText, installReasonOf } from "@/lib/install-failure";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { Problem } from "@/components/molecules/Problem";
import { keyForInstance, type KeyId } from "./key-catalog";

const signsInWithAccountOnly = (instance: InstanceInfo) => instance.driverKind === "grokAgent";

function engineMissingFor(id: KeyId, instances: readonly InstanceInfo[]): InstanceInfo | undefined {
  const engines = instances.filter((instance) => !signsInWithAccountOnly(instance) && keyForInstance(instance.instanceId) === id);
  if (engines.some((instance) => instance.snapshot.state === "available")) return undefined;
  return engines.find((instance) => instance.snapshot.state === "unavailable" && installsHere(instance.install));
}

export function useKeyEngine(id: KeyId, isKeySaved: boolean) {
  const { state, refreshInstances } = useStore();
  const api = useDeviceApi();
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const missing = isKeySaved ? engineMissingFor(id, state.instances ?? []) : undefined;
  const install = async (engine: InstanceInfo) => {
    setInstalling(true);
    setError(null);
    try {
      await api(`/api/instances/${encodeURIComponent(engine.instanceId)}/install`, { method: "POST" });
      await refreshInstances({ reportErrors: true, onlyEngine: engine.instanceId });
    } catch (cause) {
      setError(installFailedText(installReasonOf(cause), engine.displayName));
    } finally {
      setInstalling(false);
    }
  };
  return { missing, installing, error, install };
}

export function KeyEngineMissing({ of: { missing: engine, installing, error, install } }: { of: ReturnType<typeof useKeyEngine> }) {
  return engine && (
    <div data-key-engine-missing className="flex flex-col gap-1">
      <p className="flex gap-1.5 text-warning">
        <TriangleAlert size={13} aria-hidden="true" className="mt-px shrink-0" />
        <span>{t("keys.row.engineMissing", { engine: engine.displayName })}</span>
      </p>
      <Button size="row" busy={installing} data-key-engine-check onClick={() => void install(engine)} className="self-start">
        {error ? t("common.tryAgain") : t("engineSetup.serverInstall", { name: engine.displayName })}
      </Button>
      {installing && <p role="status" className="text-ink-secondary">{t("engineSetup.serverInstalling")}</p>}
      <Problem at="inline">{error}</Problem>
    </div>
  );
}

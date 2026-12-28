import { useState } from "react";
import { Check, KeyRound } from "@/icons";
import { useStore, type InstanceInfo } from "@/state/store";
import { EngineCard, engineReady } from "./EngineLibrary";
import { t } from "@/lib/i18n";
import { ApiKeyEngineSetup } from "./ApiKeyEngineSetup";
import { EngineSetup } from "./EngineSetup";
import { EngineUpdateNotice, EngineWarningNotice } from "./ServerEngineInstall";
import { AppCopyNotice } from "./EngineAppCopy";
import { AddAccount } from "./EngineAccounts";
import { DEVICE_SIGN_IN_COPY } from "./DeviceSignIn";
import { signInProvider } from "@/components/organisms/onboarding/connect-stages";
import { AntigravityFreeSpace } from "./AntigravityFreeSpace";
import { EngineAdvanced } from "./EngineAdvanced";
import { DisconnectProvider, FoundProvider } from "./ProviderConnection";
import { Button } from "@/components/atoms/Button";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { ItemRow, NoteRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { useSubPage } from "@/components/molecules/sub-page";
import { isApiKeyEngine } from "@/lib/engine-needs";
import { friendlyError } from "@/lib/plain-error";
import { useAiAppActions } from "@/state/server-data/ai-apps";

function AntigravityAccountAction({ instance, action }: { instance: InstanceInfo; action: "remove" | "signOut" }) {
  const { removeAccount, signOut } = useAiAppActions();
  const { state, dispatch } = useStore();
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = action === "remove";
  const usedBy = remove ? state.bots.filter((bot) => bot.modelSelection.instanceId === instance.instanceId).length : 0;
  const label = t(remove ? "accounts.remove" : "accounts.signOut");
  const run = async () => {
    setConfirming(false);
    setRunning(true);
    setError(null);
    try {
      const { instances } = await (remove ? removeAccount : signOut)(instance.instanceId);
      dispatch({ type: "instances", instances });
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setRunning(false);
    }
  };
  return <>
    <ItemRow title={instance.displayName}
      hint={usedBy > 0 ? t("accounts.inUse", { count: String(usedBy) }) : undefined}>
      <Button size="row" busy={running} disabled={usedBy > 0} onClick={() => setConfirming(true)}>
        {label}
      </Button>
    </ItemRow>
    {error && <NoteRow tone="danger">{error}</NoteRow>}
    <ConfirmDialog open={confirming} art={<KeyRound size={24} className="text-ink-secondary" />} title={t(remove ? "accounts.removeTitle" : "accounts.signOutTitle", { name: instance.displayName })}
      body={t(remove ? "confirm.accountRemove" : "confirm.signOutStopsWork")}
      confirmLabel={label} tone="neutral" pending={running} onCancel={() => { if (!running) setConfirming(false); }} onConfirm={() => void run()} />
  </>;
}

export function EngineRow({ instance, autoSignIn = false, onAutoSignIn, onAntigravityAdded }: {
  instance: InstanceInfo;
  autoSignIn?: boolean;
  onAutoSignIn?: () => void;
  onAntigravityAdded?: (instanceId: string) => void;
}) {
  const { open } = useSubPage();
  const signedIn = engineReady(instance) && instance.snapshot.authenticated === true && (
    instance.authentication?.method === "device-code" ? t(DEVICE_SIGN_IN_COPY[signInProvider(instance.driverKind)].connectedAccount)
      : instance.authentication?.method === "paste-code" && instance.driverKind === "claudeAgent" ? t("engineSetup.claude.connectedAccount") : null);
  return (
    <EngineCard instance={instance}>
      <FoundProvider instance={instance} />
      {!engineReady(instance) && <EngineSetup instance={instance} intent={instance.access === "custom" ? "inject" : "cloud"} rows autoSignIn={autoSignIn} onAutoSignIn={onAutoSignIn} />}
      {engineReady(instance) && isApiKeyEngine(instance) && instance.snapshot.authenticated === true && <ApiKeyEngineSetup instance={instance} rows configured />}
      {engineReady(instance) && <AppCopyNotice instance={instance} className="px-3.5" />}
      {(signedIn || instance.snapshot.update || instance.snapshot.warning) && (
        <Card>
          {signedIn && <ItemRow title={signedIn} value={<Check size={13} className="text-success" aria-label={t("onboarding.engines.ready")} />} />}
          {instance.snapshot.update && <EngineUpdateNotice update={instance.snapshot.update} instance={instance} />}
          {instance.snapshot.warning && <EngineWarningNotice warning={instance.snapshot.warning} />}
        </Card>
      )}
      {instance.freeUpSpace && <AntigravityFreeSpace instance={instance} />}
      {instance.driverKind === "antigravityAgent" && (
        <Card>
          {instance.snapshot.authenticated && <ItemRow title={instance.snapshot.account?.email ?? t("engineSetup.antigravity.emailUnavailable")} />}
          <AddAccount label={t("engineSetup.antigravity.addAccount")} endpoint="/api/instances/antigravity-accounts" extra={{ sourceInstanceId: instance.instanceId }}
            onAdded={(instanceId, displayName) => {
              onAntigravityAdded?.(instanceId);
              open(`engine:${instanceId}`, displayName);
            }} />
          {instance.snapshot.authenticated === true && instance.authentication?.signOut === true && <AntigravityAccountAction instance={instance} action="signOut" />}
          {instance.instanceId.startsWith("antigravity-") && <AntigravityAccountAction instance={instance} action="remove" />}
        </Card>
      )}
      <EngineAdvanced instance={instance} />
      <DisconnectProvider instance={instance} />
    </EngineCard>
  );
}

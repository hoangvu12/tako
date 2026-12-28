import { useState } from "react";
import { useStore, type InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { ItemRow, NoteRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { friendlyError } from "@/lib/plain-error";
import { useAiAppActions } from "@/state/server-data/ai-apps";
import { engineReady } from "./EngineLibrary";

export function FoundProvider({ instance }: { instance: InstanceInfo }) {
  const { takeFound } = useAiAppActions();
  const { refreshInstances } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!instance.found || instance.unknownDriver || instance.snapshot.state !== "available") return null;
  const use = () => {
    setBusy(true);
    setError(null);
    takeFound(instance.instanceId)
      .then(() => refreshInstances())
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setBusy(false));
  };
  return (
    <Card>
      <ItemRow title={t("engines.found.title")} hint={t("engines.found.hint", { name: instance.displayName })}>
        <Button size="row" look="primary" busy={busy} busyLabel={t("engines.found.using")} data-use-found={instance.instanceId} onClick={use}>
          {t("engines.found.use")}
        </Button>
      </ItemRow>
      {error && <NoteRow tone="danger">{error}</NoteRow>}
    </Card>
  );
}

export function DisconnectProvider({ instance }: { instance: InstanceInfo }) {
  const { hide, signOut: signOutOf } = useAiAppActions();
  const { refreshInstances } = useStore();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signsOut = instance.authentication?.signOut === true && instance.snapshot.authenticated === true;
  const name = { name: instance.displayName };
  const words = engineReady(instance)
    ? { title: t("engines.disconnect"), hint: t("engines.disconnectHint"), act: t("engines.disconnect"), actName: t("engines.disconnectName", name),
      ask: t("engines.disconnectTitle", name), body: t(signsOut ? "engines.disconnectSignOutBody" : "engines.disconnectBody", name) }
    : { title: t("engines.hideName", name), hint: t("engines.hideHint"), act: t("engines.hide"), actName: t("engines.hideName", name),
      ask: t("engines.hideTitle", name), body: t("engines.hideBody", name) };
  const disconnect = async (signOut: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (signOut) await signOutOf(instance.instanceId);
      await hide(instance.instanceId);
      setConfirming(false);
      await Promise.resolve(refreshInstances({ onlyEngine: instance.instanceId })).catch(() => {});
    } catch (cause) {
      setConfirming(false);
      setError(friendlyError(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <ItemRow title={words.title} hint={words.hint}>
        <Button size="row" busy={busy} data-disconnect-engine={instance.instanceId} aria-label={words.actName} onClick={() => setConfirming(true)}>
          {words.act}
        </Button>
      </ItemRow>
      {error && <NoteRow tone="danger">{error}</NoteRow>}
      <ConfirmDialog open={confirming} title={words.ask} body={words.body} confirmLabel={words.act} tone="neutral" pending={busy}
        alternative={signsOut ? { label: t("engines.disconnectKeepSignIn"), onClick: () => void disconnect(false) } : undefined}
        onCancel={() => { if (!busy) setConfirming(false); }} onConfirm={() => void disconnect(signsOut)} />
    </Card>
  );
}

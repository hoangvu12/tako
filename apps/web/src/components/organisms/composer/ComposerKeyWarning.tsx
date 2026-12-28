import { useId, useLayoutEffect, useState, type FormEvent } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { Button } from "@/components/atoms/Button";
import { TextField } from "@/components/atoms/TextField";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { ApiError } from "@/state/api";
import { maskKey } from "@/lib/composer-secret";
import { vaultSecretName } from "../../../../../../packages/shared/vault-ref";
import type { FollowUp } from "../../../../../../packages/shared/follow-up";
import { Notice } from "@/components/molecules/Notice";
import { FormField } from "@/components/molecules/FormDialog";
import { Dialog } from "@/components/molecules/Dialog";
import { Problem } from "@/components/molecules/Problem";
import { fieldLabelCls } from "@/components/molecules/GrokDialog";
import type { KeyGate } from "./use-key-gate";

function ComposerKeyWarning({ botName, cardLabel, onKeepOut, onSendAnyway, onDismiss }: {
  botName: string;
  cardLabel: string;
  onKeepOut: () => void;
  onSendAnyway: () => void;
  onDismiss: () => void;
}) {
  return (
    <div data-composer-key-warning="" className="mb-2" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onDismiss(); } }}>
      <Notice
        icon="key"
        title={t("composer.key.title")}
        onDismiss={onDismiss}
        actions={[
          { label: t("composer.key.toCard"), autoFocus: true, "data-key-keep-out": "", onClick: onKeepOut },
          { label: t("composer.key.sendAnyway"), "data-key-send-anyway": "", onClick: onSendAnyway },
        ]}
      >
        {t("composer.key.cardBody", { label: cardLabel, name: botName })}
      </Notice>
    </div>
  );
}

function VaultKeyDialog({ botName, keyValue, name: suggested, asIsLabel, onStore, onAsIs, onClose }: {
  botName: string;
  keyValue: string;
  name: string;
  asIsLabel: string;
  onStore: (name: string) => Promise<void>;
  onAsIs: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(suggested);
  const [nameWrong, setNameWrong] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [storing, setStoring] = useState(false);
  const formId = useId();
  const ruleId = useId();
  const store = async (event: FormEvent) => {
    event.preventDefault();
    if (storing) return;
    const chosen = name.trim();
    if (!vaultSecretName(chosen)) { setNameWrong(true); return; }
    setStoring(true); setError(null);
    try {
      await onStore(chosen);
    } catch (cause) {
      setError(cause instanceof ApiError && cause.body?.code === "home_offline" ? t("composer.vault.homeOffline") : friendlyError(cause, t("composer.vault.failed")));
      setStoring(false);
    }
  };
  return (
    <Dialog
      data-panel-modal="vault-key"
      title={t("composer.vault.title")}
      description={t("composer.vault.body", { name: botName })}
      onClose={onClose}
      footer={<div className="flex w-full flex-wrap items-center justify-end gap-2 drawer:contents">
        <span role="alert" data-vault-key-error="" className="basis-full text-end drawer:order-last drawer:basis-auto drawer:text-start text-small text-danger empty:hidden">{error}</span>
        <Button data-vault-key-as-is="" disabled={storing} onClick={onAsIs}>{asIsLabel}</Button>
        <Button look="primary" type="submit" form={formId} data-vault-key-store="" disabled={storing}>{t(storing ? "composer.vault.storing" : "composer.vault.store")}</Button>
      </div>}
    >
      <form id={formId} onSubmit={(event) => void store(event)} className="flex flex-col gap-3 pb-2">
        <div className="flex flex-col gap-1">
          <span className={fieldLabelCls}>{t("composer.vault.key")}</span>
          <span dir="ltr" data-vault-key-masked="" className="px-3 font-mono text-label text-ink">{maskKey(keyValue)}</span>
        </div>
        <FormField label={t("composer.vault.name")}>
          <TextField data-autofocus="" data-vault-key-name="" value={name} maxLength={80} spellCheck={false} autoComplete="off" disabled={storing}
            wrong={nameWrong} aria-describedby={nameWrong ? ruleId : undefined} onValueChange={(next) => { setName(next); setNameWrong(false); }} />
        </FormField>
        {nameWrong && <Problem at="inline" id={ruleId} className="px-2.5">{t("composer.vault.nameRule")}</Problem>}
      </form>
    </Dialog>
  );
}

export function KeyGateWarning({ gate, onSend }: { gate: KeyGate; onSend: (followUp: FollowUp | undefined) => void }) {
  const { held, card, botName, resend } = gate;
  useLayoutEffect(() => {
    if (!resend) return;
    gate.resent();
    onSend(resend.followUp);
  }, [resend]);
  return <>
    {held && card && (
      <ComposerKeyWarning botName={botName} cardLabel={card} onKeepOut={() => gate.keepOut(held)} onSendAnyway={() => gate.sendAsIs(onSend, held.followUp)} onDismiss={gate.dismiss} />
    )}
    <WindowPresence>
      {held && !held.cardId && (
        <VaultKeyDialog key="vault-key" botName={botName} keyValue={held.key} name={held.suggestedName} asIsLabel={t(held.pasted ? "composer.vault.pasteAsIs" : "composer.vault.sendAsIs")}
          onStore={(name) => gate.storeAndSend(held, name)} onAsIs={() => gate.goAsIs(held, onSend)} onClose={gate.dismiss} />
      )}
    </WindowPresence>
  </>;
}

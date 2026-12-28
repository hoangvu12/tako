import { useId, useRef, useState } from "react";
import { Check } from "@/icons";
import { requiredFields, type Place } from "../../../../../../packages/shared/model-providers";
import { useStore, type InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useProviderActions, type ProviderFields, type ProviderInfo } from "@/state/server-data/model-companies";
import { placeLine } from "./place-line";
import { TextField } from "@/components/atoms/TextField";
import { TextButton } from "@/components/atoms/TextButton";
import { PasswordField } from "@/components/atoms/PasswordField";
import { Button } from "@/components/atoms/Button";
import { keyCheckView, type KeyCheckView } from "@/components/organisms/keys/key-check-view";
import { KeyCheckNote } from "@/components/organisms/keys/KeyCheckNote";
import { cleanKey } from "@/components/organisms/keys/key-save";
import { keyedInApiKeys } from "@/components/organisms/keys/key-catalog";
import { FormDialog, FormField } from "@/components/molecules/FormDialog";
import { DisconnectProvider } from "./EnginesSettings";
import { engineReady } from "./EngineLibrary";
import { connectsInApp } from "@/components/organisms/onboarding/connect-flow";
import { aiTiles, type AiTileId } from "@/components/organisms/onboarding/funnel";
import { ConnectPanel, useConnectFlow } from "./SignInPill";
import { fieldLabelCls } from "@/components/molecules/GrokDialog";

const SIGN_IN_TILE: Partial<Record<string, AiTileId>> = { anthropic: "claude", openai: "chatgpt", google: "antigravity", xai: "grok" };

function connectedVia(instance: InstanceInfo): string {
  const email = instance.snapshot.account?.email;
  if (instance.access === "api" || instance.snapshot.account?.method === "api-key") return t("models.connect.viaKey", { name: instance.displayName });
  return email ? t("models.connect.viaSignInAs", { name: instance.displayName, email }) : t("models.connect.viaSignIn", { name: instance.displayName });
}

export function ConnectProviderDialog({ provider, place, model, onClose }: {
  provider: ProviderInfo;
  place: Place;
  model?: string;
  onClose: () => void;
}) {
  const { state, dispatch } = useStore();
  const { connect, listModels } = useProviderActions(provider.id);
  const flow = useConnectFlow();
  const keyField = useId();
  const signInTile = provider.signIn && SIGN_IN_TILE[provider.id]
    ? aiTiles(state.instances, engineReady, connectsInApp).find((tile) => tile.id === SIGN_IN_TILE[provider.id])
    : undefined;
  const [fields, setFields] = useState<ProviderFields>(model && provider.section === "custom" ? { model } : {});
  const [key, setKey] = useState("");
  const [check, setCheck] = useState<KeyCheckView | "checking" | null>(null);
  const checkRun = useRef(0);
  const dropCheck = () => { checkRun.current += 1; setCheck(null); };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsKey = !provider.keyless;
  const connected = provider.connected.flatMap((id) => state.instances.filter((instance) => instance.instanceId === id));
  const keyInApiKeys = needsKey && !connected.length && keyedInApiKeys(provider.id, state.config);
  const [another, setAnother] = useState(false);
  const keyed = connected.filter((instance) => instance.access === "api");
  const [name, setName] = useState("");
  const nameHint = keyed.length ? t("models.connect.keyNameHint", { name: provider.label, n: keyed.length + 1 }) : "";
  const readyWith = (withFields: ProviderFields, withKey: string) =>
    requiredFields(provider).every((field) => withFields[field.id]?.trim()) && (!needsKey || withKey.trim().length > 0);
  const ready = readyWith(fields, key);

  const set = (id: keyof ProviderFields, value: string) => {
    setFields((current) => ({ ...current, [id]: value }));
    dropCheck();
  };

  const verify = async (withFields = fields, withKey = key): Promise<KeyCheckView | null> => {
    if (!readyWith(withFields, withKey)) return null;
    const mine = ++checkRun.current;
    setCheck("checking");
    setError(null);
    try {
      const view = keyCheckView(await listModels(withFields, withKey), provider.label);
      if (mine !== checkRun.current) return null;
      setCheck(view);
      return view;
    } catch (cause) {
      if (mine !== checkRun.current) return null;
      setCheck(null);
      setError(friendlyError(cause, t("models.check.unexpected")));
      return null;
    }
  };

  const save = async (anyway = false) => {
    if (!ready || busy || check === "checking") return;
    if (!(anyway && check && check.confirm)) {
      const view = await verify();
      if (!view || view.blocks || view.confirm) return;
    }
    setBusy(true);
    setError(null);
    try {
      const { instances } = await connect(fields, key, name.trim() || undefined);
      dispatch({ type: "instances", instances });
      onClose();
    } catch (cause) {
      setError(friendlyError(cause, t("models.connect.failed")));
    } finally {
      setBusy(false);
    }
  };

  const openSignIn = () => {
    if (!signInTile) return;
    flow.start({ tile: signInTile.id, candidates: signInTile.candidates.map((candidate) => candidate.instanceId) });
  };

  if (connected.length && !another) {
    const byKey = connected.some((instance) => instance.access === "api" || instance.snapshot.account?.method === "api-key");
    return (
      <FormDialog data-panel-modal="connect-provider" data-provider-connected="" title={provider.label} description={placeLine(place)} onClose={onClose}>
        {connected.map((instance) => (
          <div key={instance.instanceId} data-provider-connection={instance.instanceId} className="flex flex-col gap-1.5">
            <p className="m-0 flex items-center gap-1.5 text-[13px] leading-[18px] text-ink">
              <Check size={13} strokeWidth={2.5} aria-hidden="true" className="shrink-0 text-success" />{connectedVia(instance)}
            </p>
            <DisconnectProvider instance={instance} />
          </div>
        ))}
        {(needsKey || provider.fields?.length) && (
          <Button data-connect-another onClick={() => setAnother(true)}>
            {t(!needsKey ? "models.connect.changeSettings" : byKey ? "models.connect.addKey" : "models.connect.useKeyInstead")}
          </Button>
        )}
      </FormDialog>
    );
  }

  return (
    <FormDialog
      data-panel-modal="connect-provider"
      title={t("models.connect.title", { name: provider.label })}
      description={[provider.note, placeLine(place), keyInApiKeys && t("models.connect.inApiKeys", { name: provider.label })].filter(Boolean).join(" ")}
      saveLabel={t("models.connect.save")} busyLabel={t("models.connect.saving")}
      canSave={ready}
      busy={busy}
      error={error}
      onSave={() => save()}
      onClose={onClose}
    >
      {signInTile && flow.state.stage !== "idle" && (
        <div data-connect-sign-in-flow="" className="py-1">
          <ConnectPanel flow={flow} name={signInTile.label} driverKind={signInTile.instance.driverKind} />
        </div>
      )}
      {provider.signIn && signInTile && flow.state.stage === "idle" && (
        <div className="flex flex-col gap-1.5">
          <Button data-connect-sign-in onClick={openSignIn}>
            {provider.signIn.label}
          </Button>
          <p className="m-0 text-center text-[12px] leading-4 text-ink-tertiary">{t("models.connect.orKey")}</p>
        </div>
      )}
      {(provider.fields ?? []).map((field) => (
        <FormField key={field.id} label={field.optional ? t("models.connect.optional", { label: field.label }) : field.label}>
          <TextField data-connect-field={field.id} value={fields[field.id] ?? ""} onValueChange={(value) => set(field.id, value)}
            placeholder={field.placeholder} spellCheck={false} autoComplete="off" />
        </FormField>
      ))}
      {needsKey && keyed.length > 0 && (
        <FormField label={t("models.connect.keyName")}>
          <TextField data-connect-key-name value={name} onValueChange={setName} maxLength={80}
            placeholder={nameHint} spellCheck={false} autoComplete="off" />
        </FormField>
      )}
      {needsKey && (
        <div className="flex flex-col gap-1">
          <label htmlFor={keyField} className={fieldLabelCls}>{t("models.connect.key")}</label>
          <PasswordField id={keyField} data-connect-key value={key} onValueChange={(next) => { setKey(next); dropCheck(); }} showLabel={t("keys.row.show")}
            onPaste={(event) => {
              const pasted = cleanKey(event.clipboardData.getData("text"));
              if (!pasted) return;
              event.preventDefault();
              setKey(pasted);
              void verify(fields, pasted);
            }}
            placeholder={provider.keyPlaceholder ?? "…"} spellCheck={false} autoComplete="off" />
        </div>
      )}
      <div className="flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] leading-4">
        {provider.keyUrl && needsKey && (
          <a href={provider.keyUrl} target="_blank" rel="noreferrer" className="whitespace-nowrap text-ink-secondary underline-offset-2 hover:text-ink hover:underline">
            {t("models.connect.getKey")}
          </a>
        )}
        <TextButton size="small" busy={check === "checking"} busyLabel={t("models.connect.checking")} data-connect-check disabled={!ready} onClick={() => void verify()} className="-ms-1.5">
          {t("models.connect.check")}
        </TextButton>
        {check && check !== "checking" && (
          <div data-connect-check-result={check.tone === "ok" ? "ok" : "failed"} className="min-w-0 basis-full">
            <KeyCheckNote view={check} keyHref={provider.keyUrl} busy={busy} saveAnywayLabel={t("models.connect.anyway")}
              onSaveAnyway={() => void save(true)}
              onUseModel={(model) => { const next = { ...fields, model }; setFields(next); void verify(next, key); }} />
          </div>
        )}
      </div>
    </FormDialog>
  );
}

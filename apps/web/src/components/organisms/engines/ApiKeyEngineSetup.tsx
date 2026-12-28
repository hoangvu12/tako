import { KeyRound } from "@/icons";
import { type InstanceInfo, useStore } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { SetupFrame, SetupHead } from "./EngineSetupFrame";
import { Button } from "@/components/atoms/Button";
import { Problem } from "@/components/molecules/Problem";
import { keyEntry, keyForInstance, type KeyId } from "@/components/organisms/keys/key-catalog";
import { openKeySettings } from "@/components/organisms/keys/key-focus";
import { ConnectionKey } from "@/components/organisms/keys/ConnectionKey";
import { KeyField } from "@/components/organisms/keys/KeyField";
import { OpenAiCompatUrl } from "@/components/organisms/keys/KeyPanels";
import { isApiKeyEngine, needsSignIn } from "@/lib/engine-needs";

function inlineKey(instance: InstanceInfo): KeyId | undefined {
  const key = keyForInstance(instance.instanceId);
  return key && keyEntry(key).kind === "key" ? key : undefined;
}

export function GrokKeyInstead({ className, rows }: { className?: string; rows: boolean }) {
  return (
    <SetupFrame data-engine-setup-key-instead="" rows={rows} className={className}>
      <SetupHead rows={rows} icon={KeyRound} description={t("engineSetup.grok.notInstalled")} />
      <KeyField id="xai" className={cn("mt-2 px-0 pb-0", rows && "-ms-2.5")} />
    </SetupFrame>
  );
}

export function ApiKeyEngineSetup({ instance, className, rows, configured = false }: { instance: InstanceInfo; className?: string; rows: boolean; configured?: boolean }) {
  const { dispatch } = useStore();
  const inline = inlineKey(instance);
  const added = instance.addedConnection !== undefined;
  const keyless = instance.addedConnection?.key === "none";
  const copy = configured
    ? { title: keyless ? "engineSetup.apiKey.noneTitle" : "engineSetup.apiKey.configuredTitle", description: keyless ? "engineSetup.apiKey.noneDescription" : null } as const
    : inline === "openaiCompat"
      ? { title: "engineSetup.apiKey.compatTitle", description: "engineSetup.apiKey.inlineCompat" } as const
      : { title: "engineSetup.apiKey.title", description: inline || added ? "engineSetup.apiKey.inline" : "engineSetup.apiKey.description" } as const;
  return (
    <SetupFrame data-engine-setup-api-key={configured ? "configured" : ""} rows={rows} className={className}>
      <SetupHead rows={rows} icon={KeyRound} title={t(copy.title, { name: instance.displayName })} description={copy.description && t(copy.description)} />
      {!inline && isApiKeyEngine(instance) && needsSignIn(instance) && (
        <Problem at="inline" className="mt-2">{t("engineSetup.apiKey.rejected")}</Problem>
      )}
      {inline === "openaiCompat" && <div className={cn("mt-3", rows && "-ms-2.5")}><OpenAiCompatUrl /></div>}
      {inline && <KeyField id={inline} rejected={isApiKeyEngine(instance) && needsSignIn(instance)} className={cn("mt-2 px-0 pb-0", rows && "-ms-2.5")} />}
      {added && <ConnectionKey key={instance.instanceId} instance={instance} className={cn("mt-2", rows && "-ms-2.5")} />}
      {!inline && !added && !configured && (
        <Button size={rows ? "row" : "window"} icon={<KeyRound />}
          onClick={() => dispatch(openKeySettings(keyForInstance(instance.instanceId) ?? (instance.driverKind === "openai-compat" ? "openaiCompat" : undefined)))} className="mt-3 self-start">
          {t("engineSetup.apiKey.open")}
        </Button>
      )}
    </SetupFrame>
  );
}

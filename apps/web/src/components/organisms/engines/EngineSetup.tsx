import { useState } from "react";
import { Download, ExternalLink, LogIn } from "@/icons";
import { type InstanceInfo } from "@/state/store";
import { cn } from "@/lib/cn";
import { useOtherDevice } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { DEVICE_SIGN_IN_COPY, DeviceSignIn } from "./DeviceSignIn";
import { signInProvider } from "@/components/organisms/onboarding/connect-stages";
import { ClaudeSignIn } from "./ClaudeSignIn";
import { ApiKeyEngineSetup, GrokKeyInstead } from "./ApiKeyEngineSetup";
import { CommandRow } from "./CommandRow";
import { RefreshEngines } from "./EngineLibrary";
import { AppCopySetup } from "./EngineAppCopy";
import { SetupFrame, SetupHead } from "./EngineSetupFrame";
import { rowHintCls, rowTitleCls } from "@/components/molecules/Row";
import { EngineSetupRows } from "./EngineSetupRows";
import { ManagedEngineSetup } from "./ManagedEngineSetup";
import { ServerEngineInstall } from "./ServerEngineInstall";
import { grokKeyInstead, notInstalledYet } from "./engine-setup-facts";
import { apiKeySetup, needsSignIn } from "@/lib/engine-needs";

export function EngineSetup({
  instance,
  className,
  intent = "cloud",
  description: descriptionOverride,
  rows = false,
  autoSignIn = false,
  onAutoSignIn,
}: {
  instance: InstanceInfo;
  className?: string;
  intent?: "cloud" | "inject";
  description?: string;
  rows?: boolean;
  autoSignIn?: boolean;
  onAutoSignIn?: () => void;
}) {
  const device = useOtherDevice();
  const [checked, setChecked] = useState(false);
  const install = instance.install;
  const unavailable = instance.snapshot.state === "unavailable" ? instance.snapshot.reason : undefined;
  const reason = unavailable && (checked || !notInstalledYet(unavailable)) ? unavailable : undefined;
  const signInCommand = install?.signInCommand;
  const signInOnly = intent === "cloud" && needsSignIn(instance);
  const deviceSignIn = signInOnly && instance.authentication?.method === "device-code";
  const browserSignIn = signInOnly && instance.authentication?.method === "browser-pkce";
  const pasteSignIn = signInOnly && instance.authentication?.method === "paste-code" && instance.driverKind === "claudeAgent";
  const managedSignIn = signInOnly && (Boolean(install?.managed) || (instance.driverKind === "antigravityAgent" && instance.authentication?.method === "paste-code"));
  const provider = signInProvider(instance.driverKind);
  const command = signInOnly ? signInCommand : undefined;
  const title = signInOnly
    ? t("engineSetup.signInTitle", { name: instance.displayName })
    : t("engineSetup.setupTitle", { name: instance.displayName });
  const description = descriptionOverride ?? (signInOnly
    ? browserSignIn
      ? t("engineSetup.chatgpt.description")
      : deviceSignIn
      ? t(DEVICE_SIGN_IN_COPY[provider].description)
      : pasteSignIn
      ? t("engineSetup.claude.description")
      : managedSignIn
      ? t("engineSetup.managedSignIn")
      : t("engineSetup.terminalSignInCheck")
    : intent === "inject"
      ? t("engineSetup.injectDesc")
      : instance.driverKind === "codex" && notInstalledYet(unavailable)
        ? t("engineSetup.codexOwnCopy")
      : install?.server
        ? t("engineSetup.serverInstallDesc", { name: instance.displayName })
      : install?.managed
        ? t("engineSetup.managedDesc")
        : t("engineSetup.cantInstallHere", { name: instance.displayName }));

  const onlyThere = device && !apiKeySetup(instance) && (signInOnly || !install?.server);
  const plain = (heading: string, text: string, data?: Record<`data-${string}`, string>) => (
    <SetupFrame {...data} rows={rows} className={className}>
      <div data-row-title="" className={rows ? rowTitleCls : "text-label font-semibold text-ink"}>{heading}</div>
      <p data-row-hint="" className={cn("m-0 min-w-0 wrap-anywhere", rows ? rowHintCls : "mt-1 text-small leading-relaxed text-ink-secondary")}>{text}</p>
    </SetupFrame>
  );

  if (onlyThere) {
    return plain(title, t("otherDevice.setUpThere", { name: instance.displayName, device: device.name }), { "data-engine-setup-on-host": "" });
  }

  if (apiKeySetup(instance)) {
    return <ApiKeyEngineSetup instance={instance} className={className} rows={rows} />;
  }

  if (intent === "cloud" && grokKeyInstead(instance)) {
    return <GrokKeyInstead className={className} rows={rows} />;
  }

  if (instance.unknownDriver) {
    return plain(t("engineSetup.unknownDriver.title"), t("engineSetup.unknownDriver.body", { driver: instance.driverKind }), { "data-engine-unknown-driver": "" });
  }

  if (!install) {
    return plain(t("engineSetup.notReady", { name: instance.displayName }), instance.snapshot.reason ?? t("engineSetup.noReason"));
  }

  if (signInOnly && install.appCopy && !deviceSignIn && !browserSignIn && !pasteSignIn) {
    return <AppCopySetup instance={instance} className={className} rows={rows} />;
  }

  if (rows && !deviceSignIn && !browserSignIn && !pasteSignIn && !install.managed && !managedSignIn) {
    return <EngineSetupRows instance={instance} title={title} description={description} command={command ?? null}
      signInOnly={signInOnly} />;
  }

  return (
    <SetupFrame rows={rows} className={className}>
      <SetupHead rows={rows} icon={signInOnly ? LogIn : Download} title={title} description={description} />

      {reason && (
        <p role="alert" className="mt-2 min-w-0 text-small leading-relaxed [overflow-wrap:anywhere] text-danger">
          {reason}
        </p>
      )}

      {deviceSignIn || browserSignIn ? (
        <DeviceSignIn key={instance.instanceId} instanceId={instance.instanceId} browserPkce={browserSignIn} provider={provider} />
      ) : pasteSignIn ? (
        <ClaudeSignIn key={instance.instanceId} instanceId={instance.instanceId} />
      ) : install.server && !signInOnly ? (
        <ServerEngineInstall instance={instance} mode="install" />
      ) : install.managed || managedSignIn ? (
        <ManagedEngineSetup key={instance.instanceId} instance={instance} signInOnly={signInOnly} autoStart={autoSignIn} onAutoStart={onAutoSignIn} />
      ) : command ? (
        <CommandRow command={command} actionLabel={t("engineSetup.openSignIn")} />
      ) : null}

      {signInOnly && signInCommand && !deviceSignIn && !browserSignIn && !pasteSignIn && !install.managed && !managedSignIn && (
        <div className="mt-3 pt-2">
          <RefreshEngines key={instance.instanceId} onChecked={() => setChecked(true)} />
        </div>
      )}

      {signInOnly && install.docsUrl && (
        <a
          href={install.docsUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-2.5 inline-flex items-center gap-1.5 text-small font-medium text-accent hover:underline"
        >
          {t("engineSetup.viewGuide")}<ExternalLink size={12} aria-hidden="true" />
        </a>
      )}
    </SetupFrame>
  );
}

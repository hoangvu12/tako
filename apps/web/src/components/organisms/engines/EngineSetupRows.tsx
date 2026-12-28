import { useState } from "react";
import { type InstanceInfo, useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { ServerEngineInstall } from "./ServerEngineInstall";
import { notInstalledYet, serverTerminal } from "./engine-setup-facts";
import { Button } from "@/components/atoms/Button";
import { CopyRow, ItemRow, NavRow, NoteRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { openExternalLink } from "@/lib/app-links";
import { friendlyError } from "@/lib/plain-error";

export function EngineSetupRows({ instance, title, description, command, signInOnly }: {
  instance: InstanceInfo;
  title: string;
  description: string;
  command: string | null;
  signInOnly: boolean;
}) {
  const { refreshInstances } = useStore();
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [opened, setOpened] = useState<boolean | null>(null);
  const [checked, setChecked] = useState(false);
  const install = instance.install!;
  const canOpen = Boolean(command) && serverTerminal() && opened !== false;
  const unavailable = instance.snapshot.state === "unavailable" ? instance.snapshot.reason : undefined;
  const reason = unavailable && (checked || !notInstalledYet(unavailable)) ? unavailable : undefined;
  const check = async () => {
    setChecking(true);
    setCheckError(null);
    try { await refreshInstances({ reportErrors: true, onlyEngine: instance.instanceId }); setChecked(true); }
    catch (cause) { setCheckError(friendlyError(cause)); }
    finally { setChecking(false); }
  };
  return (
    <Card data-settings-block="engine-setup">
      {install.server && !signInOnly ? (
        <ServerEngineInstall instance={instance} mode="install" rows={{ title, hint: description }} />
      ) : !signInOnly ? (
        <ItemRow title={title} hint={description} tone="warn" />
      ) : (
        <>
          <ItemRow title={title} hint={description}>
            {canOpen && (
              <Button size="row" onClick={() => void window.takoDesktop!.openInstallTerminal!(command!).then((done) => setOpened(Boolean(done)))}>
                {opened ? t("engineSetup.opened") : t("engineSetup.terminal")}
              </Button>
            )}
          </ItemRow>
          {command && <CopyRow title={t("settings.s2.engine.command")} text={command} copyLabel={t("engineSetup.copyCommand")} />}
          {opened === false && <NoteRow>{t("engineSetup.noTerminal")}</NoteRow>}
        </>
      )}
      {reason && <NoteRow tone="danger">{reason}</NoteRow>}
      {signInOnly && install.signInCommand && (
        <NavRow drill={false} title={checking ? t("common.checking") : t("engines.library.refresh")} hint={t("settings.s2.engine.sameMachineShort")} disabled={checking} onClick={() => void check()} />
      )}
      {checkError && <NoteRow tone="danger">{t("engineSetup.checkFailed", { reason: checkError })}</NoteRow>}
      {signInOnly && install.docsUrl && <NavRow external title={t("engineSetup.viewGuide")} onClick={() => void openExternalLink(install.docsUrl!)} />}
    </Card>
  );
}

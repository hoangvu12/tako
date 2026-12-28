import { useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { botEngine, signedOutWithoutBackup } from "@/lib/failed-turn";
import { trailingRows } from "@/lib/failed-reply";
import { useStore, type Bot, type InstanceInfo } from "@/state/store";
import { freeFallback } from "../../../../../../packages/shared/ai-ranking";
import { rowFailureKind } from "../../../../../../packages/shared/failure-plan";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { ConnectAiDialog } from "@/components/organisms/onboarding/ConnectAi";
import { Notice } from "@/components/molecules/Notice";
import { useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";

export function aiRunsOnServer(capabilities: ReturnType<typeof useDesktopCapabilities>["capabilities"]): boolean {
  return capabilities.remote === true;
}

export function freeBackupAnswering(bot: Bot, instances: readonly InstanceInfo[]): InstanceInfo | undefined {
  const engine = botEngine(bot, [...instances]);
  return engine && freeFallback(engine) && engineReady(engine) ? engine : undefined;
}

export function ComposerSignInNotice({ bot }: { bot: Bot }) {
  const { state, dispatch } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const device = useOtherDevice();
  const [connecting, setConnecting] = useState(false);
  const refused = trailingRows(bot.messages).failures.some((message) => message.tool !== undefined && rowFailureKind(message.tool) === "signed_out");
  const engine = refused ? signedOutWithoutBackup(bot, state.instances, state.config?.automaticRecovery) : undefined;
  const backup = !engine && bot.messages.some((message) => message.role === "user") ? freeBackupAnswering(bot, state.instances) : undefined;
  if (backup) {
    return (
      <div className="mb-2" data-free-backup-notice="">
        <Notice actions={[{ label: t("composer.freeBackup.connect"), onClick: () => setConnecting(true) }]}>{t("composer.freeBackup", { engine: backup.displayName })}</Notice>
        <WindowPresence>{connecting && <ConnectAiDialog key="connect-ai" tested={null} onClose={() => setConnecting(false)} />}</WindowPresence>
      </div>
    );
  }
  if (!engine) return null;
  const line = device ? t("failedReply.signedOutDevice", { engine: engine.displayName, device: device.name }) : t(aiRunsOnServer(capabilities) ? "failedReply.signedOutServer" : "failedReply.signedOutHere", { engine: engine.displayName });
  return (
    <div className="mb-2" data-sign-in-notice="">
      <Notice actions={[{ label: t("chat.notice.signIn"), onClick: () => dispatch({ type: "toggleAppSettings", open: true, section: "engines" }) }]}>{line}</Notice>
    </div>
  );
}

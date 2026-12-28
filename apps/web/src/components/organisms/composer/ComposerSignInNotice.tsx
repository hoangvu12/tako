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
import { NOTICE_LINE } from "@/components/organisms/chat/ChatErrorBanner";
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
      <div className="w-full px-5" data-free-backup-notice="">
        <div role="status" className={`mb-2 ${NOTICE_LINE} text-ink-secondary`}>
          <span dir="auto" className="min-w-0">{t("composer.freeBackup", { engine: backup.displayName })}</span>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => setConnecting(true)}
            className="shrink-0 cursor-pointer rounded-sm font-medium text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus">
            {t("composer.freeBackup.connect")}
          </button>
        </div>
        <WindowPresence>{connecting && <ConnectAiDialog key="connect-ai" tested={null} onClose={() => setConnecting(false)} />}</WindowPresence>
      </div>
    );
  }
  if (!engine) return null;
  const line = device ? t("failedReply.signedOutDevice", { engine: engine.displayName, device: device.name }) : t(aiRunsOnServer(capabilities) ? "failedReply.signedOutServer" : "failedReply.signedOutHere", { engine: engine.displayName });
  return (
    <div className="w-full px-5" data-sign-in-notice="">
      <div role="status" className={`mb-2 ${NOTICE_LINE} text-ink-secondary`}>
        <span dir="auto" className="min-w-0">{line}</span>
        <span aria-hidden="true">·</span>
        <button type="button" onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: "engines" })}
          className="shrink-0 cursor-pointer rounded-sm font-medium text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus">
          {t("chat.notice.signIn")}
        </button>
      </div>
    </div>
  );
}

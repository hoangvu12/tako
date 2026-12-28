import { useState } from "react";

import { followUpWhen, useCancelFollowUp, type WaitFollowUp } from "@/lib/bot-follow-ups";
import { conversationLabel } from "@/lib/bot-conversations";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useStore, type Bot } from "@/state/store";
import { botOpensTo, openBotThread } from "@/state/thread-navigation";
import type { WaitsFor } from "../../../../../../packages/shared/waits";
import { OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { pillCls, Row, Surface } from "@/components/molecules/RoutineRows";

function waitsForText(waitsFor: WaitsFor): string | null {
  switch (waitsFor.kind) {
    case "url_contains": return t("followUp.waits.pageSays", { page: waitsFor.url, text: waitsFor.text });
    case "url_missing": return t("followUp.waits.pageStopsSaying", { page: waitsFor.url, text: waitsFor.text });
    case "file_exists": return t("followUp.waits.fileExists", { file: waitsFor.path });
    case "file_missing": return t("followUp.waits.fileGone", { file: waitsFor.path });
    case "file_changed": return t("followUp.waits.fileChanged", { file: waitsFor.path });
    case "process_running": return t("followUp.waits.programRunning", { program: waitsFor.process });
    case "process_gone": return t("followUp.waits.programStopped", { program: waitsFor.process });
    case "bot_idle": return t("followUp.waits.botDone", { name: waitsFor.botName });
    case "time": return null;
  }
}

export function FollowUpBody({ bot, item, onOpenChat }: { bot: Bot; item: WaitFollowUp; onOpenChat?: () => void }) {
  const { dispatch } = useStore();
  const cancelFollowUp = useCancelFollowUp();
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string>();
  const { threadId, waitsFor, followUp } = item.wait;
  const waits = waitsForText(waitsFor);
  const task = bot.tasks?.find((one) => one.threadId === threadId);
  const cancel = () => {
    setCancelling(true);
    setError(undefined);
    cancelFollowUp(item).catch((cause: unknown) => setError(friendlyError(cause))).finally(() => setCancelling(false));
  };
  const openChat = () => {
    onOpenChat?.();
    openBotThread(dispatch, bot, threadId);
  };
  return (
    <>
      <Surface data-routine-card="follow-up">
        <Row name="when" label={t("routines.inline.when")} error={error} stacks>
          <span className="min-w-0">{followUpWhen(item)}</span>
          <OffWhileOffline>
            <button type="button" data-follow-up-action="cancel" aria-label={t("botPanel.followUp.cancel", { name: item.name })} disabled={cancelling} onClick={cancel} className={pillCls}>{t("common.cancel")}</button>
          </OffWhileOffline>
        </Row>
        {waits && <Row name="waits-for" label={t("followUp.waitsFor")} stacks><span className="min-w-0 wrap-anywhere">{waits}</span></Row>}
        <Row name="chat" label={t("followUp.setIn")}>
          <span dir="auto" className="min-w-0 truncate">{conversationLabel({ main: botOpensTo(bot) === threadId, title: task?.title ?? "" })}</span>
          <button type="button" data-follow-up-action="open-chat" onClick={openChat} className={pillCls}>{t("followUp.openChat")}</button>
        </Row>
      </Surface>
      {followUp && (
        <Surface data-routine-card="then">
          <div className="px-3.5 py-2 in-[.tako-mobile]:px-4">
            <h3 className="m-0 text-[13px] font-medium leading-[18px] text-ink in-[.tako-mobile]:text-[15px]">{t("followUp.then")}</h3>
            <p dir="auto" className="m-0 mt-1 whitespace-pre-wrap wrap-anywhere text-[14px] leading-[21px] text-ink-secondary in-[.tako-mobile]:text-[16px]">{followUp}</p>
          </div>
        </Surface>
      )}
    </>
  );
}

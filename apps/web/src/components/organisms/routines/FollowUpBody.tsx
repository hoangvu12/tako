import { useState } from "react";

import { followUpWhen, useCancelFollowUp, type WaitFollowUp } from "@/lib/bot-follow-ups";
import { conversationLabel } from "@/lib/bot-conversations";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useStore, type Bot } from "@/state/store";
import { botOpensTo, openBotThread } from "@/state/thread-navigation";
import type { WaitsFor } from "../../../../../../packages/shared/waits";
import { Button } from "@/components/atoms/Button";
import { OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { Rows } from "@/components/molecules/RowGroup";
import { ItemRow } from "@/components/molecules/Row";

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
      <Rows look="page" data-routine-card="follow-up" className="mt-4">
        <ItemRow data-routine-row="when" title={t("routines.inline.when")} error={error}>
          <span className="min-w-0">{followUpWhen(item)}</span>
          <OffWhileOffline>
            <Button size="row" data-follow-up-action="cancel" aria-label={t("botPanel.followUp.cancel", { name: item.name })} busy={cancelling} onClick={cancel}>{t("common.cancel")}</Button>
          </OffWhileOffline>
        </ItemRow>
        {waits && <ItemRow data-routine-row="waits-for" title={t("followUp.waitsFor")}><span className="min-w-0 wrap-anywhere">{waits}</span></ItemRow>}
        <ItemRow data-routine-row="chat" title={t("followUp.setIn")}>
          <span dir="auto" className="min-w-0 truncate">{conversationLabel({ main: botOpensTo(bot) === threadId, title: task?.title ?? "" })}</span>
          <Button size="row" data-follow-up-action="open-chat" onClick={openChat}>{t("followUp.openChat")}</Button>
        </ItemRow>
      </Rows>
      {followUp && (
        <Rows look="page" data-routine-card="then" className="mt-4">
          <div className="px-3.5 py-2 in-[.tako-mobile]:px-4 in-[.tako-mobile]:py-3">
            <h3 className="m-0 text-label font-medium text-ink in-[.tako-mobile]:text-lead">{t("followUp.then")}</h3>
            <p dir="auto" className="m-0 mt-1 whitespace-pre-wrap wrap-anywhere text-body text-ink-secondary in-[.tako-mobile]:text-base in-[.tako-mobile]:leading-5.5">{followUp}</p>
          </div>
        </Rows>
      )}
    </>
  );
}

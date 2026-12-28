import { useEffect, useRef, useState, type ReactNode } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { useDeviceApi, useOtherDevice } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { plainCauseReason } from "../../../../../../packages/shared/failure-plan";
import type { FailedReplyReason } from "../../../../../../packages/shared/failed-turn";
import { openBotSettings } from "@/components/organisms/bot-panel/panel-link";
import { errorWaitsForFix } from "@/state/chat-error";
import { useStore, type AppState } from "@/state/store";
import { freeFallback } from "../../../../../../packages/shared/ai-ranking";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { Notice } from "@/components/molecules/Notice";
import { ConnectAiDialog } from "@/components/organisms/onboarding/ConnectAi";

export function ChatNotice({ notice }: { notice: AppState["notice"] }) {
  if (!notice) return null;
  return (
    <div className="mb-2">
      {notice.kind === "note" && notice.connect ? <ConnectAiNote>{notice.text}</ConnectAiNote>
        : notice.kind === "note" && notice.found ? <FoundAiNote found={notice.found}>{notice.text}</FoundAiNote>
        : <Notice>{noticeWords(notice)}</Notice>}
    </div>
  );
}

function noticeWords(notice: NonNullable<AppState["notice"]>) {
  if (notice.kind === "note") return notice.text;
  if (notice.kind === "steer-images") return t("composer.queued.steerImagesHeld");
  if (notice.kind === "bot-gone") return t("thread.botGone");
  return notice.botName ? t("conversation.goneShowing", { name: notice.botName }) : t("conversation.gone");
}

function ConnectAiNote({ children }: { children: ReactNode }) {
  const { state, dispatch } = useStore();
  const [open, setOpen] = useState(false);
  const connected = state.instances.some((instance) => !freeFallback(instance) && engineReady(instance));
  const close = () => {
    setOpen(false);
    if (connected) dispatch({ type: "notice", notice: null });
  };
  return <>
    <Notice actions={[{ label: t("onboarding.meet.connectAi"), "data-connect-ai-note": "", onClick: () => setOpen(true) }]}>{children}</Notice>
    <WindowPresence>{open && <ConnectAiDialog key="connect-ai" tested={null} onClose={close} />}</WindowPresence>
  </>;
}

function FoundAiNote({ children, found }: { children: ReactNode; found: { instanceId: string; name: string } }) {
  const { dispatch, refreshInstances } = useStore();
  const api = useDeviceApi();
  const [busy, setBusy] = useState(false);
  const use = () => {
    setBusy(true);
    void api(`/api/instances/${encodeURIComponent(found.instanceId)}`, { method: "PATCH", body: JSON.stringify({ chosen: true }) })
      .then(() => refreshInstances())
      .then(() => dispatch({ type: "notice", notice: null }), (cause: unknown) => {
        setBusy(false);
        dispatch({ type: "error", message: friendlyError(cause) });
      });
  };
  return <Notice actions={[{ label: t("engines.found.use"), busy, busyLabel: t("engines.found.using"), "data-use-found-ai": found.instanceId, onClick: use }]}>{children}</Notice>;
}

export function ChatErrorBanner({ message, onDismiss, botId }: { message: string | null; onDismiss: () => void; botId?: string }) {
  if (!message) return null;
  const refused = errorWaitsForFix(message) ? plainCauseReason(message) : undefined;
  if (refused) return <RefusedSendCard reason={refused} botId={botId} onDismiss={onDismiss} />;
  const plain = friendlyError(message);
  return (
    <div className="mb-2">
      <Notice tone="danger" title={plain} details={plain !== message ? message : undefined} onDismiss={onDismiss} />
    </div>
  );
}

function RefusedSendCard({ reason, botId, onDismiss }: { reason: FailedReplyReason; botId?: string; onDismiss: () => void }) {
  const { state, dispatch } = useStore();
  const offline = useOtherDevice()?.offline;
  const selection = state.bots.find((bot) => bot.id === botId)?.modelSelection;
  const setAs = `${botId ?? ""}/${selection?.instanceId ?? ""}/${selection?.model ?? ""}`;
  const shownFor = useRef(setAs);
  useEffect(() => { if (shownFor.current !== setAs) onDismiss(); }, [setAs, onDismiss]);
  const fixWith = (open: () => void) => () => { onDismiss(); open(); };
  const [sentence, fix] = reason === "key_rejected"
    ? [t("failedReply.keyRejected", { engine: t("failedReply.yourAi") }), { label: t("failedReply.updateKey"), onClick: fixWith(() => dispatch({ type: "toggleAppSettings", open: true, section: "connections" })) }]
    : reason === "plan_limit"
      ? [t("failedReply.plan"), null]
      : reason === "folder_gone"
        ? [t("failedReply.folder"), botId ? { label: t("botPanel.page.folder"), onClick: fixWith(() => openBotSettings(dispatch, "access", { botId, page: "folder" })) } : null]
        : [t("chat.refused.model"), { label: t("chat.refused.pickModel"), onClick: fixWith(() => openBotSettings(dispatch, "model", botId ? { botId } : {})) }];
  return (
    <div className="mb-2" data-refused-send={reason}>
      <Notice tone="danger" title={t("chat.refused.title")} onDismiss={onDismiss} actions={fix && !offline ? [fix] : []}>{sentence}</Notice>
    </div>
  );
}

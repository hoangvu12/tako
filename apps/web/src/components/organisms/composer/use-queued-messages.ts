import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { prependComposerDraft } from "@/lib/drafts";
import { useStore, type Bot } from "@/state/store";
import { composerCanSteerQueuedMessages } from "./ComposerQueuedMessages";
import type { ComposerField } from "./use-composer-field";

const STEERING_GIVES_UP_MS = 20_000;

export function useQueuedMessages({ bot, threadId, field, locked, blocking }: {
  bot: Bot | undefined;
  threadId: string;
  field: ComposerField;
  locked: boolean;
  blocking: boolean;
}) {
  const { state, dispatch } = useStore();
  const items = state.pendingQueued[threadId] ?? [];
  const busy = Boolean(bot?.busy), waiting = items.length;
  const joinsTheTurn = state.instances.find((one) => one.instanceId === bot?.modelSelection.instanceId)?.capabilities?.queueing === true;
  const headId = items.find((item) => !item.runsAlone)?.queueId;

  const [steering, setSteering] = useState(false);
  useEffect(() => setSteering(false), [threadId, headId]);
  useEffect(() => {
    if (!busy || waiting === 0) { setSteering(false); return; }
    if (!steering) return;
    const timer = window.setTimeout(() => setSteering(false), STEERING_GIVES_UP_MS);
    return () => window.clearTimeout(timer);
  }, [busy, waiting, steering]);
  const steer = () => {
    if (!headId || !bot) return;
    setSteering(true);
    const settle = () => setSteering(false);
    if (joinsTheTurn) dispatch({ type: "steerQueued", botId: bot.id, threadId, queueId: headId, onError: settle, onSettled: settle });
    else dispatch({ type: "interrupt", botId: bot.id, threadId, onError: settle });
  };

  const shownDraft = useRef(field.draftId);
  useLayoutEffect(() => { shownDraft.current = field.draftId; }, [field.draftId]);
  const editOnceRemoved = (queueId: string) => {
    const words = items.find((item) => item.queueId === queueId)?.text;
    if (!bot || words === undefined) return;
    dispatch({
      type: "cancelQueued", botId: bot.id, threadId, queueId,
      onCancelled: () => {
        if (words) prependComposerDraft(field.draftId, words);
        if (shownDraft.current === field.draftId) field.placeCaret(words.length);
      },
    });
  };

  return {
    items,
    steering,
    steerInterrupts: !joinsTheTurn,
    onSteer: composerCanSteerQueuedMessages(busy, locked, waiting, blocking) ? steer : undefined,
    onCancel: (queueId: string) => { if (bot) dispatch({ type: "cancelQueued", botId: bot.id, threadId, queueId }); },
    onEdit: locked ? undefined : editOnceRemoved,
  };
}

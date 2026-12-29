import { useMemo } from "react";
import { splitTranscriptAttachments } from "@/lib/composer-attachments";
import { saidOnACall } from "@/lib/hidden-chat-line";
import { peerLine } from "@/lib/peer-message";
import { routineToRun, useRoutineRetry } from "@/lib/routine-retry";
import { useStore, type Bot, type Message } from "@/state/store";
import { useSteadyHandler } from "./use-steady-handler";

const isOnItsWay = (message: Message) => message.id.startsWith("optimistic-");

function carriesAttachments(message: Message): boolean {
  if (!message.text) return false;
  const attached = splitTranscriptAttachments(message.text);
  return attached.images.length > 0 || attached.files.length > 0;
}

export function useLatestAsks(bot: Bot, messages: readonly Message[]) {
  const { state, dispatch } = useStore();
  const [lastAsked, lastTyped] = useMemo(() => {
    const said = messages.filter((m) => m.role === "user" && m.kind === "text" && !peerLine(m));
    return [said.at(-1), said.findLast((m) => !m.reaction && !saidOnACall(m))];
  }, [messages]);
  const isPlain = useMemo(() => Boolean(lastTyped && !lastTyped.forwarded && !carriesAttachments(lastTyped)), [lastTyped]);
  const editableId = lastTyped && isPlain && !bot.busy && !isOnItsWay(lastTyped) ? lastTyped.id : null;
  const { retry, known: routine, canRetry } = useRoutineRetry(lastAsked, state.routines, bot.deviceOffline ? undefined : state.routinesLoadState);
  const askAgain = useSteadyHandler(() => {
    if (bot.busy) return;
    if (retry) {
      const routineId = routineToRun(retry);
      if (routineId) dispatch({ type: "runRoutine", routineId });
      return;
    }
    if (lastAsked && (lastAsked.text || lastAsked.forwarded) && !isOnItsWay(lastAsked)) dispatch({ type: "editMessage", botId: bot.id, threadId: bot.threadId, messageId: lastAsked.id, text: lastAsked.text ?? "" });
  });
  return { lastTyped, editableId, askAgain, canAskAgain: canRetry && !bot.deviceOffline, routine: routine ?? undefined };
}

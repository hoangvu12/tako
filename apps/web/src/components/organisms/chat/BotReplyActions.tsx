import { memo, use } from "react";
import { useOtherDevice } from "@/lib/other-device";
import { friendlyError } from "@/lib/plain-error";
import { api, type Message } from "@/state/store";
import { useChatRows } from "./chat-rows-context";
import { copyItem, forwardItem, useAskedTruncate, useBotMessageMenu, useForwarding, usePin } from "./message-menu";
import { ChatBusyContext, MessageActions, ReplyAction } from "./MessageActions";
import { ReactAction } from "./Reactions";
import { StopSpeakingButton, useSpeechOf } from "./SpeakButton";
import { canBePaused } from "../../../../../../packages/shared/routine-run";

export const BotReplyActions = memo(function BotReplyActions({ message, text, isPeer, pinned, onRegenerate }: { message: Message; text: string; isPeer: boolean; pinned: boolean; onRegenerate?: () => void }) {
  const { botId, threadId, voiceId, tts, localVoice, canReact, dispatch, onReply } = useChatRows();
  const busy = onRegenerate ? use(ChatBusyContext) : false;
  const offline = useOtherDevice()?.offline;
  const isSpeaking = useSpeechOf(message.id) !== "idle";
  const canTakeBack = !isPeer && canReact && message.kind === "text" && message.parentId && !message.id.startsWith("optimistic-");
  const truncate = useAskedTruncate(canTakeBack ? () => dispatch({ type: "truncateFrom", botId, threadId, messageId: message.id }) : undefined);
  const onForward = useForwarding(message);
  const speech = { text, botId, messageId: message.id, voiceId, tts, localVoice };
  const menu = useBotMessageMenu({
    ...speech,
    canSpeak: message.kind === "text" && !isPeer,
    onRegenerate: !busy && !offline ? onRegenerate : undefined,
    onTruncate: truncate,
    pin: usePin(message.id, pinned),
    onStopSending: message.automation && canBePaused(message.automation) && !offline ? () => void api("/api/proactive/stop", { method: "POST", body: JSON.stringify({ threadId, messageId: message.id }) }).catch((error: unknown) => dispatch({ type: "error", message: friendlyError(error), threadId })) : undefined,
  });
  return (
    <MessageActions side="bot" at={message.at} forceOpen={isSpeaking} menu={[...copyItem(text), ...(isPeer ? [] : forwardItem(onForward)), ...menu]}>
      {canReact && !isPeer && <ReactAction threadId={threadId} message={message} />}
      <ReplyAction onReply={() => onReply(message)} />
      {text && isSpeaking && <StopSpeakingButton {...speech} />}
    </MessageActions>
  );
});

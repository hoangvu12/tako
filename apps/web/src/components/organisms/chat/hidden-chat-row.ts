import { isStatusActivity } from "@/lib/activity-runs";
import { saidOnACall } from "@/lib/hidden-chat-line";
import { isOwnSubagent } from "@/lib/event-of";
import { peerLine, peerRequest, threadMail } from "@/lib/peer-message";
import type { Message } from "@/state/store";
import { settledCardLeavesNothing } from "@/components/organisms/message-cards/OptionsCardRow";
import { routineStartName } from "@/components/organisms/routines/RoutineStartLine";
import { isCancelledTranscriptRow, PERSON_STOPPED_TURN_NAME } from "../../../../../../packages/shared/client-cancel";
import { isPureLeakedBotText } from "../../../../../../packages/shared/system-message-guard.ts";
import { quietRow } from "./chat-bubble";
import { richRowKind } from "./RichMessageRow";

function isWork(message: Message, botId: string): boolean {
  if (message.compacted || message.opened || isOwnSubagent(message, botId)) return true;
  const mail = threadMail(message);
  return mail?.kind === "result" || (mail?.kind === "message" && mail.fromChild);
}

export function hiddenChatRow(message: Message, botId: string, showToolCalls: boolean): boolean {
  if (saidOnACall(message) || message.forModel || message.reaction || message.tool?.newSession) return true;
  if (isCancelledTranscriptRow(message) && message.tool?.name !== PERSON_STOPPED_TURN_NAME) return true;
  if (!showToolCalls && isWork(message, botId)) return true;
  switch (richRowKind(message)) {
    case "activity":
      return Boolean(message.peerResume) || (!isStatusActivity(message) && quietRow(message, showToolCalls));
    case "compaction":
    case "digest":
      return true;
    case "screen":
      return !showToolCalls;
    case "secret":
      return !message.secret;
    case "signin":
      return !message.signIn;
    case "connector":
      return !message.connector;
    case "compacted":
      return !message.compacted;
    case "call":
      return !message.call;
    case "options":
      return Boolean(message.helperFollowup || settledCardLeavesNothing(message));
    case "ui":
      return Boolean(message.ui?.deleted);
    case "widget":
    case "app":
    case "design":
    case "own-voice":
    case "routine.run":
      return false;
    default:
      if (message.document) return false;
      if (message.role === "user" && !peerLine(message) && !peerRequest(message, botId)) return routineStartName(message) !== null;
      return !message.attachments?.length && isPureLeakedBotText(message.text);
  }
}

import { useQuotedMessage } from "@/state/server-data/quoted-messages";
import type { Message } from "@/state/store";
import { useChatRows } from "./chat-rows-context";
import { ReplyQuote } from "./ReplyQuote";

type Answered = Message | "coming" | undefined;

export function useAnsweredMessage(threadId: string, message: Message, loaded: Message | undefined): Answered {
  const quoted = useQuotedMessage(threadId, message.replyToId, loaded);
  return message.allowedRequest ? undefined : quoted;
}

export function AnsweredMessage({ answered, threadId, fallbackName, isFarBack }: { answered: Answered; threadId: string; fallbackName: string; isFarBack: boolean }) {
  const { dispatch } = useChatRows();
  if (!answered) return null;
  return (
    <div className="mb-2">
      <ReplyQuote message={answered} fallbackName={fallbackName} isFarBack={isFarBack} onJump={(target) => dispatch({ type: "focusMessage", threadId, messageId: target.id })} />
    </div>
  );
}

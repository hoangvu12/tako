import { useRef } from "react";
import { useStore } from "@/state/store";
import { activeLocale } from "@/lib/i18n";
import { prependComposerDraft } from "@/lib/drafts";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import { saysYes, yesSettles } from "../../../../packages/shared/typed-yes";
import type { Pending } from "./PendingApproval";

export function useTypedYes({ pending, threadId, botId, draftId, text }: {
  pending: Pending | undefined; threadId: string; botId: string | undefined; draftId: string; text: string;
}) {
  const { dispatch } = useStore();
  const answerFailed = useAnswerFailed();
  const requestWhenTypingBegan = useRef<string>(undefined);
  const latest = useRef({ requestId: pending?.requestId, text });
  latest.current = { requestId: pending?.requestId, text };
  const noteTyping = useRef(() => {
    if (!latest.current.text) requestWhenTypingBegan.current = latest.current.requestId;
  }).current;
  const allows = (): boolean => {
    if (!pending || pending.requestId !== requestWhenTypingBegan.current || !yesSettles(pending.message.card) || !saysYes(text, activeLocale())) return false;
    dispatch({
      type: "decideRequest", threadId, requestId: pending.requestId, behavior: "allow", typedYes: text,
      onError: (_, showBanner) => {
        prependComposerDraft(draftId, text);
        answerFailed({ botId, threadId, messageId: pending.message.id }, showBanner);
      },
    });
    return true;
  };
  return { noteTyping, allows };
}

import { useLayoutEffect, useRef } from "react";
import { useStore } from "@/state/store";
import { activeLocale } from "@/lib/i18n";
import { draftText, onDraftText, prependComposerDraft } from "@/lib/drafts";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import { saysYes, yesSettles } from "../../../../../../packages/shared/typed-yes";
import type { Pending } from "@/components/organisms/message-cards/PendingApproval";

const BY_KEYS: ReadonlySet<string> = new Set(["insertText", "insertCompositionText", "insertFromComposition", "deleteContentBackward", "deleteContentForward", "deleteWordBackward", "deleteWordForward", "deleteSoftLineBackward"]);

export function useTypedYes({ pending, threadId, botId, draftId }: {
  pending: Pending | undefined; threadId: string; botId: string | undefined; draftId: string;
}) {
  const { dispatch } = useStore();
  const answerFailed = useAnswerFailed();
  const typed = useRef<{ text: string; requestId: string | undefined }>(undefined);
  useLayoutEffect(() => {
    const forgetOnceChangedOtherwise = () => { if (typed.current?.text !== draftText(draftId)) typed.current = undefined; };
    forgetOnceChangedOtherwise();
    return onDraftText(draftId, forgetOnceChangedOtherwise);
  }, [draftId]);
  const noteInput = (next: string, inputType: string | undefined) => {
    const began = draftText(draftId) ? typed.current : { requestId: pending?.requestId };
    typed.current = began && inputType && BY_KEYS.has(inputType) ? { text: next, requestId: began.requestId } : undefined;
  };
  const allows = (): boolean => {
    const text = draftText(draftId);
    if (!pending || typed.current?.text !== text || pending.requestId !== typed.current.requestId || !yesSettles(pending.message.card) || !saysYes(text, activeLocale())) return false;
    dispatch({
      type: "decideRequest", threadId, requestId: pending.requestId, behavior: "allow", typedYes: text,
      onError: (_, showBanner) => {
        prependComposerDraft(draftId, text);
        answerFailed({ botId, threadId, messageId: pending.message.id }, showBanner);
      },
    });
    return true;
  };
  return { noteInput, allows };
}

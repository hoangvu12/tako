import { createContext, useCallback, useContext, useEffect, useRef } from "react";
import { useIsPresent } from "motion/react";

import { reportFailedAnswer, type FailedAnswer } from "@/state/failed-answers";

export const AnswersInInbox = createContext(false);

export type AnswerFailed = (request: Omit<FailedAnswer, "inInbox">, showInCard: () => void) => void;

export function useAnswerFailed(): AnswerFailed {
  const inInbox = useContext(AnswersInInbox);
  const present = useIsPresent();
  const onScreen = useRef(false);
  useEffect(() => {
    onScreen.current = present;
    return () => { onScreen.current = false; };
  }, [present]);
  return useCallback(({ botId, name, threadId, messageId }, showInCard) => {
    if (onScreen.current) showInCard();
    else reportFailedAnswer({ botId, name, threadId, messageId, inInbox });
  }, [inInbox]);
}

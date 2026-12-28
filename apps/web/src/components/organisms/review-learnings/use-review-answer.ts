import { useState } from "react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useMemorySaves } from "@/state/server-data/bot-memory";

interface Answering { id: string; as: "approve" | "reject" }

export function useReviewAnswer(botId: string): { answering: Answering | null; error: string | null; approve: (id: string) => void; reject: (id: string) => void } {
  const saves = useMemorySaves(botId);
  const [answering, setAnswering] = useState<Answering | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answer = (which: Answering, sent: Promise<unknown>) => {
    setAnswering(which);
    setError(null);
    sent.catch((cause: unknown) => setError(friendlyError(cause, t("botPanel.memory.changeFailed")))).finally(() => setAnswering(null));
  };
  return { answering, error, approve: (id) => answer({ id, as: "approve" }, saves.keep(id)), reject: (id) => answer({ id, as: "reject" }, saves.forget(id)) };
}

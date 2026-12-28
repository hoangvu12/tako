import { useState } from "react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useMemorySaves } from "@/state/server-data/bot-memory";

export function useReviewAnswer(botId: string): { busy: boolean; error: string | null; approve: (id: string) => void; reject: (id: string) => void } {
  const saves = useMemorySaves(botId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = (sent: Promise<unknown>) => {
    setBusy(true);
    setError(null);
    sent.catch((cause: unknown) => setError(friendlyError(cause, t("botPanel.memory.changeFailed")))).finally(() => setBusy(false));
  };
  return { busy, error, approve: (id) => answer(saves.keep(id)), reject: (id) => answer(saves.forget(id)) };
}

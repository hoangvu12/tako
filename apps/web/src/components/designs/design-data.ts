import { useCallback, useEffect, useState } from "react";
import { friendlyError } from "@/lib/plain-error";
import { api, ApiError } from "@/state/store";
import type { Design } from "../../../../../packages/shared/design/design";
import { designPath } from "../../../../../packages/shared/design/routes";

export type DesignProblem = "gone" | "unread";

export function useDesign(botId: string, designId: string, revision: number): { design: Design | null; problem: DesignProblem | null; reason: string; retry: () => void } {
  const [read, setRead] = useState<{ design: Design | null; problem: DesignProblem | null; reason: string }>({ design: null, problem: null, reason: "" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    void api<Design>(designPath(botId, designId)).then(
      (design) => setRead((now) => (now.design && now.design.revision > design.revision ? now : { design, problem: null, reason: "" })),
      (error: unknown) => setRead((now) => ({ ...now, problem: error instanceof ApiError && error.status === 404 ? "gone" : "unread", reason: friendlyError(error, "") })),
    );
  }, [botId, designId, revision, attempt]);
  const retry = useCallback(() => {
    setRead((now) => ({ ...now, problem: null }));
    setAttempt((count) => count + 1);
  }, []);
  return { ...read, retry };
}

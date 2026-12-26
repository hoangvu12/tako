import { useEffect } from "react";
import { plainCauseReason } from "../../../../packages/shared/failure-plan";
import { ApiError } from "./api";

export const CHAT_ERROR_CLEAR_MS = 6_000;

export function isNoAiRefusal(error: unknown): error is ApiError {
  return error instanceof ApiError && error.body?.code === "no_ai";
}

export function refusalFoundAi(error: ApiError): { instanceId: string; name: string } | undefined {
  const found = error.body?.found as { instanceId?: unknown; name?: unknown } | undefined;
  return typeof found?.instanceId === "string" && typeof found.name === "string" ? { instanceId: found.instanceId, name: found.name } : undefined;
}

/** A no-AI refusal the person can fix here by connecting one. */
export function refusalConnects(error: ApiError): boolean {
  return error.body?.connect === true;
}

export function errorWaitsForFix(error: string): boolean {
  const reason = plainCauseReason(error);
  return reason !== undefined && reason !== "no_ai";
}

export function useChatErrorClear(error: string | null, clear: () => void): void {
  useEffect(() => {
    if (!error || errorWaitsForFix(error)) return;
    const timer = setTimeout(clear, CHAT_ERROR_CLEAR_MS);
    return () => clearTimeout(timer);
  }, [error, clear]);
}

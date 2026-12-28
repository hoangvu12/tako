import { useRef } from "react";

import type { ComputerInUse } from "../../../../../packages/shared/computer-use";
import type { Bot } from "../store";
import type { Read } from "./read";
import { useRead } from "./use-read";

interface InUse {
  using: ComputerInUse | null;
}

const computerInUse = (botId: string, threadId: string): Read<InUse> => ({
  path: `/api/bots/${encodeURIComponent(botId)}/computer-use?threadId=${encodeURIComponent(threadId)}`,
  due: { on: ["computer-use"] },
  answer: (body) => body as InUse,
  alwaysOfThisServer: true,
});

export function useComputerInUse({ id, threadId, busy }: Pick<Bot, "id" | "threadId" | "busy">): ComputerInUse | null | undefined {
  const { value, isNewest, failed } = useRead(busy ? computerInUse(id, threadId) : null);
  const answeredFor = useRef<string | null>(null);
  if (!busy) answeredFor.current = null;
  else if (isNewest || failed) answeredFor.current = threadId;
  if (!busy) return null;
  return answeredFor.current === threadId ? value?.using ?? null : undefined;
}

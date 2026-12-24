import { useEffect, useState } from "react";

import { api, type Bot } from "@/state/store";
import type { ComputerInUse } from "../../../../packages/shared/computer-use";
import { listenLiveFrames } from "./live-events";

/** The person's own computer this chat's turn works on; undefined until the server has said. */
export function useComputerInUse({ id, threadId, busy }: Pick<Bot, "id" | "threadId" | "busy">): ComputerInUse | null | undefined {
  const [heard, setHeard] = useState<{ threadId: string; using: ComputerInUse | null } | null>(null);
  useEffect(() => {
    if (!busy) return setHeard(null);
    let asked = 0;
    const hear = (using: ComputerInUse | null) => { asked++; setHeard({ threadId, using }); };
    const ask = () => {
      const mine = ++asked;
      const answered = (using: ComputerInUse | null) => { if (mine === asked) hear(using); };
      void api(`/api/bots/${encodeURIComponent(id)}/computer-use?threadId=${encodeURIComponent(threadId)}`, { background: true })
        .then(({ using }: { using?: ComputerInUse | null }) => answered(using ?? null), () => answered(null));
    };
    ask();
    const stop = listenLiveFrames({
      onFrame: (frame) => { if (frame.kind === "computer-use" && frame.threadId === threadId) hear(frame.using); },
      onMissedFrames: ask,
    });
    return () => { asked++; stop(); };
  }, [id, threadId, busy]);
  if (!busy) return null;
  return heard?.threadId === threadId ? heard.using : undefined;
}

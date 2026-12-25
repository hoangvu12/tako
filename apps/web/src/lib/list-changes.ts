import { useEffect, useRef } from "react";

import { LIST_CHANGED_FRAME, type ChangedList } from "../../../../packages/shared/list-changes";
import type { ServerFrame } from "../../../../packages/shared/wire";
import { listenLiveFrames } from "./live-events";

type Changed = ChangedList | ServerFrame["kind"];

export function useRereadOn(changed: readonly Changed[], reread: () => void): void {
  const latest = useRef(reread);
  latest.current = reread;
  const wanted = changed.join(" ");
  useEffect(() => {
    if (!wanted) return;
    const kinds = new Set<string>([...wanted.split(" "), "lists.stale"]);
    return listenLiveFrames({
      onFrame: (frame) => { if (kinds.has(frame.kind === LIST_CHANGED_FRAME ? frame.list : frame.kind)) latest.current(); },
      onMissedFrames: () => latest.current(),
    });
  }, [wanted]);
}

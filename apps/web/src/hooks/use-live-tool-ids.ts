import { createContext, useMemo, useRef } from "react";
import { liveToolIds, type LiveToolRun, type ToolRunMessage } from "@/lib/tool-liveness";

export const LiveToolsContext = createContext<ReadonlySet<string>>(new Set());

const sameIds = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id));

export function useLiveToolIds(messages: readonly ToolRunMessage[], run: LiveToolRun): ReadonlySet<string> {
  const previous = useRef<ReadonlySet<string> | null>(null);
  const { busy, turnStartedAt } = run;
  return useMemo(() => {
    const next = liveToolIds(messages, { busy, turnStartedAt });
    if (previous.current && sameIds(previous.current, next)) return previous.current;
    return (previous.current = next);
  }, [messages, busy, turnStartedAt]);
}

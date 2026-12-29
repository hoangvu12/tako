import type { ComputerInUse } from "../../../packages/shared/computer-use.ts";
import { closesItsTabs, isBrowserTool } from "../browser/tools.ts";

const LONG_CALL_MS = 2_000;

export type Watch = ComputerInUse["watch"];

export function createWatching(changed: (watch: Watch | null) => void) {
  let watch: Watch | null = null;
  const set = (next: Watch | null) => {
    if (watch === next) return;
    watch = next;
    changed(next);
  };
  const uses = (tool: string) => set(isBrowserTool(tool) && watch !== "screen" ? "tab" : "screen");
  const tabGone = () => { if (watch === "tab") set(null); };
  return {
    now: () => watch,
    uses,
    used: (tool: string) => (closesItsTabs(tool) ? tabGone() : uses(tool)),
    tabGone,
    nothing: () => set(null),
    async during<T>(tool: string, work: () => Promise<T>, counts: () => boolean): Promise<T> {
      const longCall = setTimeout(() => { if (counts()) uses(tool); }, LONG_CALL_MS);
      try { return await work(); } finally { clearTimeout(longCall); }
    },
  };
}

export type Watching = ReturnType<typeof createWatching>;

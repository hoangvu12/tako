import { useCallback, useEffect, useRef, useState } from "react";

import { BOTS_LOOK_TIME_BOX_MS, lookForOtherBots, planBotMove, type BotMovePlan } from "@/lib/bot-move";
import { api, useStore } from "@/state/store";

/** Looks for other agent apps' bots on this computer and plans their move; the plan is null while looking, and stays
 * empty when nothing is here. The bringing in itself is bringChosen's (BringIn). */
/** `downloads: false`: Grok bot exports in Downloads are not looked for (the first run, where macOS must not ask yet). */
/** `ms`: how long the look may take before it counts as nothing found (BOTS_LOOK_TIME_BOX_MS by default). */
export function useBotMove(options: { look?: boolean; downloads?: boolean; ms?: number } = {}) {
  const { state } = useStore();
  const [plan, setPlan] = useState<BotMovePlan | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  const bots = useRef(state.bots);
  bots.current = state.bots;

  const look = useCallback(async () => {
    setPlan(null);
    const [found, servers] = await Promise.all([
      lookForOtherBots(options.ms, { downloads: options.downloads !== false }),
      api<{ servers?: Array<{ name: string }> }>("/api/mcp/servers", { timeoutMs: options.ms ?? BOTS_LOOK_TIME_BOX_MS }).then((answer) => answer.servers ?? [], () => []),
    ]);
    const next = planBotMove(found, { bots: bots.current, servers: new Set(servers.map((server) => server.name)), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    setIncomplete(found.incomplete);
    setPlan(next);
    return next;
  }, [options.downloads, options.ms]);

  useEffect(() => {
    if (options.look !== false) void look();
  }, [look, options.look]);

  return { plan, incomplete, look };
}

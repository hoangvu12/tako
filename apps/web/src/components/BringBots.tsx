import { useCallback, useEffect, useRef, useState } from "react";

import { BOTS_LOOK_TIME_BOX_MS, lookForOtherBots, planBotMove, type BotMovePlan } from "@/lib/bot-move";
import { api, useStore } from "@/state/store";

export function useBotMove(options: { look?: boolean } = {}) {
  const { state } = useStore();
  const [plan, setPlan] = useState<BotMovePlan | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  const bots = useRef(state.bots);
  bots.current = state.bots;

  const look = useCallback(async () => {
    setPlan(null);
    const [found, servers] = await Promise.all([
      lookForOtherBots(),
      api<{ servers?: Array<{ name: string }> }>("/api/mcp/servers", { timeoutMs: BOTS_LOOK_TIME_BOX_MS }).then((answer) => answer.servers ?? [], () => []),
    ]);
    const next = planBotMove(found, { bots: bots.current, servers: new Set(servers.map((server) => server.name)), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    setIncomplete(found.incomplete);
    setPlan(next);
    return next;
  }, []);

  useEffect(() => {
    if (options.look !== false) void look();
  }, [look, options.look]);

  return { plan, incomplete, look };
}

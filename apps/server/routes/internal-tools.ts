import { createEngineLimitsRoutes, type EngineLimitsDeps } from "./engine-limits.ts";
import { documentTextRoute, type DocumentTextContext } from "./document-text.ts";
import { createDuskNotificationRoutes, type LiveNotificationsDeps } from "./dusk-notifications.ts";
import { PASS } from "./table.ts";
import { createXResearchInternalRoutes, type XResearchDeps } from "./x-research.ts";

export function createInternalToolRoutes(deps: { xResearch: XResearchDeps; notifications: LiveNotificationsDeps; engineLimits: EngineLimitsDeps }) {
  const routes = [createXResearchInternalRoutes(deps.xResearch), documentTextRoute, createDuskNotificationRoutes(deps.notifications), createEngineLimitsRoutes(deps.engineLimits)];
  return async (ctx: DocumentTextContext & { botId: string; threadId: string }): Promise<typeof PASS | void> => {
    for (const route of routes) if (await route(ctx) !== PASS) return;
    return PASS;
  };
}

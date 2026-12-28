import { createEngineLimitsRoutes, type EngineLimitsDeps } from "./engine-limits.ts";
import { documentTextRoute, type DocumentTextContext } from "./document-text.ts";
import { createTakoNotificationRoutes, type LiveNotificationsDeps } from "./tako-notifications.ts";
import { PASS } from "./table.ts";
import { createXResearchInternalRoutes, type XResearchDeps } from "./x-research.ts";

export function createInternalToolRoutes(deps: { xResearch: XResearchDeps; notifications: LiveNotificationsDeps; engineLimits: EngineLimitsDeps }) {
  const routes = [createXResearchInternalRoutes(deps.xResearch), documentTextRoute, createTakoNotificationRoutes(deps.notifications), createEngineLimitsRoutes(deps.engineLimits)];
  return async (ctx: DocumentTextContext & { botId: string; threadId: string; isLookUpOnCall: boolean }): Promise<typeof PASS | void> => {
    for (const route of routes) if (await route(ctx) !== PASS) return;
    return PASS;
  };
}

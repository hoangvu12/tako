// The agents tools' internal calls that need only the capability's bot and conversation, its body and its folders: research,
// a document's text, Dusk's notifications and the usage limits. Runs inside index.ts's /api/internal/ block, after the
// capability bearer is checked; each route answers its own paths and passes the rest on.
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

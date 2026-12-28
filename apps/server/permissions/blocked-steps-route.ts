import { BLOCKED_STEP_PATH } from "../drivers/agents-blocked-step-tool.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { BlockedSteps } from "./blocked-steps.ts";

const ASKED = "The person will decide. Do that step again now, unchanged: this time they get its approval card. A changed step is checked as a new one.";
const NOT_BLOCKED = "Tako blocked no step of yours under that id, so there is nothing to ask. Do the step itself: Tako checks it, and tells you if it is blocked.";

export function createBlockedStepRoute(deps: { blocks: BlockedSteps; asking: { botId: string; threadId: string }; readBody(): Promise<Record<string, unknown>> }): RouteHandler {
  return async ({ method, path, res, json }) => {
    if (method !== "POST" || path !== BLOCKED_STEP_PATH) return PASS;
    const { block } = await deps.readBody();
    return deps.blocks.askThePerson(deps.asking, String(block)) ? json(res, 200, { text: ASKED }) : json(res, 409, { error: NOT_BLOCKED });
  };
}

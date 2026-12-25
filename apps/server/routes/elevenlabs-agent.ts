import { z } from "zod";

import { AgentTrouble, type ElevenLabsAgents } from "../voice/elevenlabs-agents.ts";
import { PASS, type RouteHandler } from "./table.ts";

const AGENTS = "/api/voice/elevenlabs/agents";
const AGENT = "/api/voice/elevenlabs/agent";
const TAKO_AGENT = "/api/voice/elevenlabs/tako-agent";

const choice = z.discriminatedUnion("whose", [
  z.object({ whose: z.literal("tako") }).strict(),
  z.object({ whose: z.literal("own"), id: z.string().regex(/^[\w-]{1,120}$/) }).strict(),
]);

/** The ElevenLabs agent that takes the calls: one Tako makes, or one of the person's own, which is only ever read. */
export function createElevenLabsAgentRoutes({ agents, key }: { agents: ElevenLabsAgents; key(): string }): RouteHandler {
  return async ({ req, res, path, method, json, readBody }) => {
    if (method === "GET" && path === AGENT) return json(res, 200, await agents.state());
    if (method === "DELETE" && path === AGENT) return json(res, 200, await agents.stop());
    if (method === "DELETE" && path === TAKO_AGENT) return json(res, 200, await agents.removeTako());
    const listing = method === "GET" && path === AGENTS;
    const choosing = method === "PUT" && path === AGENT;
    if (!listing && !choosing) return PASS;
    if (!key()) return json(res, 409, { error: "No key is saved for ElevenLabs.", trouble: "nothing-set-up" });
    if (listing) {
      try { return json(res, 200, { agents: await agents.list() }); }
      catch (error) {
        if (error instanceof AgentTrouble) return json(res, 200, { trouble: error.why });
        throw error;
      }
    }
    const parsed = choice.safeParse(await readBody(req).catch(() => undefined));
    if (!parsed.success) return json(res, 400, { error: "That choice was not valid." });
    return json(res, 200, await agents.use(parsed.data));
  };
}

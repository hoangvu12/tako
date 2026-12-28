import { createCallVoice, type CallVoiceDeps } from "../voice/presets/call-voice.ts";
import { PASS, type RouteHandler } from "./table.ts";

const CALL_VOICE = /^\/api\/threads\/([\w-]+)\/call-voice$/;

export function createCallVoiceRoutes({ hasThread, ...deps }: CallVoiceDeps & { hasThread(threadId: string): boolean }): RouteHandler {
  const voice = createCallVoice(deps);
  return async ({ res, path, method, json }) => {
    const threadId = CALL_VOICE.exec(path)?.[1];
    if (!threadId) return PASS;
    if (!hasThread(threadId)) return json(res, 404, { error: "There is no such chat." });
    if (method === "GET") return json(res, 200, voice.now(threadId));
    if (method === "POST") return json(res, 202, voice.download(threadId));
    if (method === "DELETE") return json(res, 200, await voice.stop(threadId));
    return PASS;
  };
}

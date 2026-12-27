import { z } from "zod";

import { COMPUTER_MAY, type ComputerInUse, type ComputerMay, type ComputerMayChange, type ComputerUseView } from "../../../packages/shared/computer-use.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface ComputerUseRouteDeps {
  view(deviceId: string): Promise<ComputerUseView>;
  change(deviceId: string, may: ComputerMay): Promise<ComputerUseView>;
  inUse(threadId: string): ComputerInUse | null;
  /** What the chat's bot sees on the computer or page it works on, as a data URL; null while there is nothing to show. */
  picture(botId: string, threadId: string): Promise<string | null>;
  person(auth: RequestAuth): boolean;
}

const mayChange: z.ZodType<ComputerMayChange> = z.strictObject({ may: z.enum(COMPUTER_MAY) });

/** Security: a bot's own shell can call this server too, so only a person's request changes what bots may do on a computer. */
export function createComputerUseRoutes(deps: ComputerUseRouteDeps): RouteHandler {
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    if (method === "GET" && /^\/api\/bots\/[\w-]+\/computer-use$/.test(path)) return json(res, 200, { using: deps.inUse(url.searchParams.get("threadId") ?? "") });
    const [, seenBotId] = /^\/api\/bots\/([\w-]+)\/computer-use\/picture$/.exec(path) ?? [];
    if (seenBotId && method === "POST") {
      if (!deps.person(auth)) return json(res, 403, { error: "Only a person can look at what a bot sees." });
      return json(res, 200, { picture: await deps.picture(seenBotId, url.searchParams.get("threadId") ?? "") });
    }
    const [, deviceId] = /^\/api\/computer-use\/([\w-]+)$/.exec(path) ?? [];
    if (!deviceId || (method !== "PUT" && method !== "GET")) return PASS;
    try {
      if (method === "GET") return json(res, 200, await deps.view(deviceId));
      if (!deps.person(auth)) return json(res, 403, { error: "Only a person can change what bots may do on a computer." });
      const change = mayChange.safeParse(await readBody(req));
      if (!change.success) return json(res, 400, { error: z.prettifyError(change.error) });
      return json(res, 200, await deps.change(deviceId, change.data.may));
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      return json(res, error.status, { error: error.message });
    }
  };
}

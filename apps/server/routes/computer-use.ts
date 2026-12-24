import { z } from "zod";

import { COMPUTER_MAY, type ComputerInUse, type ComputerMay, type ComputerMayChange, type ComputerUseView } from "../../../packages/shared/computer-use.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface ComputerUseRouteDeps {
  view(deviceId: string): Promise<ComputerUseView>;
  change(deviceId: string, botId: string, may: ComputerMay): Promise<ComputerUseView>;
  inUse(threadId: string): ComputerInUse | null;
  person(auth: RequestAuth): boolean;
}

const mayChange: z.ZodType<ComputerMayChange> = z.strictObject({ may: z.enum(COMPUTER_MAY) });

/** Security: a bot's own shell can call this server too, so only a person's request changes what a bot may use. */
export function createComputerUseRoutes(deps: ComputerUseRouteDeps): RouteHandler {
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    if (method === "GET" && /^\/api\/bots\/[\w-]+\/computer-use$/.test(path)) return json(res, 200, { using: deps.inUse(url.searchParams.get("threadId") ?? "") });
    const [, deviceId, botId] = /^\/api\/computer-use\/([\w-]+)(?:\/bots\/([\w-]+))?$/.exec(path) ?? [];
    if (!deviceId || method !== (botId ? "PUT" : "GET")) return PASS;
    try {
      if (!botId) return json(res, 200, await deps.view(deviceId));
      if (!deps.person(auth)) return json(res, 403, { error: "Only a person can change which bots may use a computer." });
      const change = mayChange.safeParse(await readBody(req));
      if (!change.success) return json(res, 400, { error: z.prettifyError(change.error) });
      return json(res, 200, await deps.change(deviceId, botId, change.data.may));
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      return json(res, error.status, { error: error.message });
    }
  };
}

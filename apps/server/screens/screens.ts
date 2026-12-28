import { z } from "zod";

import type { ScreenOpened, ScreenSharing, ScreenStill, ScreenWatching } from "../../../packages/shared/screens.ts";
import type { DesktopApp } from "../desktop-app.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute, type LinkCaller } from "../device-link/route.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";

const SESSION_DESCRIPTION_LIMIT = 100_000;
const path = z.object({ viewer: z.string(), watched: z.string() });
const display = z.object({ id: z.string(), width: z.number(), height: z.number() });

const opened: z.ZodType<ScreenOpened> = z.discriminatedUnion("state", [
  z.object({ state: z.literal("ready"), path, displays: z.array(display) }),
  z.object({ state: z.literal("locked"), path }),
  z.object({ state: z.literal("off"), path }),
]);
const still: z.ZodType<ScreenStill> = z.object({ image: z.string().startsWith("data:image/").nullable() });
const watching: z.ZodType<ScreenWatching> = z.object({ answer: z.string() });
const sharing: z.ZodType<ScreenSharing> = z.object({ on: z.boolean(), saved: z.boolean() });
const stopped = z.object({});

const ROUTES = {
  open: linkRoute("screens-open", z.strictObject({}), opened),
  still: linkRoute("screens-still", z.strictObject({ display: z.string() }), still),
  watch: linkRoute("screens-watch", z.strictObject({ id: z.string().max(100), display: z.string(), offer: z.string().max(SESSION_DESCRIPTION_LIMIT) }), watching),
  stop: linkRoute("screens-stop", z.strictObject({ id: z.string().max(100) }), stopped),
  sharing: linkRoute("screens-sharing", z.strictObject({ on: z.boolean().optional() }), sharing),
};
type ScreenAction = keyof typeof ROUTES;

/** Security: only a person's request leaves this Device. The Device that is watched trusts the asking Device's server for
 * that, as every device link route does. */
export function startScreens(deps: { link: DeviceLink; app: Pick<DesktopApp, "ask">; person(auth: RequestAuth): boolean }): RouteHandler {
  const { link, app } = deps;

  const askApp = async (action: ScreenAction, input: object) => {
    const reply = await app.ask(`screens/${action}`, input);
    if ("error" in reply.body) throw new DeviceLinkError(reply.status, reply.body.error);
    return reply.body.state as never;
  };
  const answerHere = (action: ScreenAction) => async (input: object, caller: LinkCaller) => {
    const viewer = link.devices().find((device) => device.id === caller.id)?.name;
    if (!viewer) throw new DeviceLinkError(403, "This device doesn't know the one that asks.");
    return askApp(action, { ...input, viewer, path: { viewer: caller.address, watched: caller.ownAddress } });
  };
  for (const action of Object.keys(ROUTES) as ScreenAction[]) link.handle(ROUTES[action] as typeof ROUTES.watch, answerHere(action));

  return async ({ req, res, path: asked, method, auth, json, readBody }) => {
    const [, deviceId, action] = /^\/api\/screens\/([\w-]+)\/(open|still|watch|stop|sharing)$/.exec(asked) ?? [];
    const isRead = method === "GET" && action === "sharing";
    if (!deviceId || (method !== "POST" && !isRead)) return PASS;
    if (!deps.person(auth)) return json(res, 403, { error: "Only a person can open another device's screen." });
    const route = ROUTES[action as ScreenAction];
    const input = route.input.safeParse(isRead ? {} : await readBody(req, SESSION_DESCRIPTION_LIMIT * 2));
    if (!input.success) return json(res, 400, { error: z.prettifyError(input.error) });
    try {
      if (deviceId === link.id && action === "sharing") return json(res, 200, await askApp(action, input.data));
      return json(res, 200, await link.call(deviceId, route as typeof ROUTES.watch, input.data as z.input<typeof ROUTES.watch.input>));
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      return json(res, error.status, { error: error.message });
    }
  };
}

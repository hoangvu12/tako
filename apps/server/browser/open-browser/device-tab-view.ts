import type { ServerResponse } from "node:http";
import { z } from "zod";

import { relayAnswer } from "../../device-bots/serve.ts";
import type { DeviceLink } from "../../device-link/link.ts";
import { linkRoute } from "../../device-link/route.ts";
import { json } from "../../harness/http.ts";
import type { createDeviceBrowser } from "./device-browser.ts";

const WATCH = "device-browser-live";
const VIEW = "x-tako-view";
const STILL_ALLOWED_MS = 5_000;

const id = z.string().min(1).max(200);
const view = z.strictObject({ chat: id, owner: id, person: id, resume: id.nullable(), together: z.boolean() });
export type TabView = z.infer<typeof view>;

const action = z.strictObject({ chat: id, owner: id, viewerId: id, body: z.record(z.string(), z.unknown()) });
export type TabAction = z.infer<typeof action>;
const actRoute = linkRoute("device-browser-act", action, z.object({ answer: z.unknown() }));
const closeRoute = linkRoute("device-browser-close", z.strictObject({ chat: id }), z.object({ closed: z.boolean() }));

/** Shows a chat's own tab from the computer it works on. */
export function deviceTabView({ link, browser }: {
  link: Pick<DeviceLink, "id" | "call" | "handle" | "rawRequest" | "handleRawRequest">;
  browser: Pick<ReturnType<typeof createDeviceBrowser>, "watch" | "act" | "close">;
}) {
  const watchHere = ({ chat, ...about }: TabView, res: ServerResponse) => browser.watch(chat, about, res);
  const actHere = async ({ chat, ...about }: TabAction) => ({ answer: await browser.act(chat, about) });

  const closeHere = async ({ chat }: { chat: string }) => ({ closed: await browser.close(chat) });

  link.handleRawRequest(WATCH, async (req, res) => {
    req.resume();
    try {
      await watchHere(view.parse(JSON.parse(decodeURIComponent(String(req.headers[VIEW])))), res);
    } catch (error) {
      if (!res.headersSent) json(res, Number(Reflect.get(Object(error), "status")) || 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  link.handle(actRoute, actHere);
  link.handle(closeRoute, closeHere);

  return {
    /** `allowed` is asked again while the view is open: a person who signed out sees no more. */
    async watch(deviceId: string, about: TabView, res: ServerResponse, allowed: () => boolean): Promise<void> {
      const still = setInterval(() => { if (!allowed()) res.destroy(); }, STILL_ALLOWED_MS);
      res.once("close", () => clearInterval(still));
      if (deviceId === link.id) return watchHere(about, res);
      relayAnswer(await link.rawRequest(deviceId, WATCH, { headers: { [VIEW]: encodeURIComponent(JSON.stringify(about)) } }), res);
    },
    async act(deviceId: string, about: TabAction): Promise<unknown> {
      return (await (deviceId === link.id ? actHere(about) : link.call(deviceId, actRoute, about))).answer;
    },
    close: (deviceId: string, chat: string) => (deviceId === link.id ? closeHere({ chat }) : link.call(deviceId, closeRoute, { chat })),
  };
}

import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it } from "vite-plus/test";

import { createBotLifecycleRoutes, type BotLifecycleRouteDeps } from "./bot-lifecycle.ts";
import type { RouteContext } from "./table.ts";

it("names the bot that did not stop, and still ends its automation", async () => {
  const cancelled: string[] = [];
  const handler = createBotLifecycleRoutes({
    store: { bots: [{ id: "a", name: "Pepper", computer: "local" }, { id: "b", name: "Scout", computer: "local" }] },
    routines: () => ({ activeBotRunForBot: (id: string) => ({ id: `run-${id}` }), cancelRun: async (id: string) => { cancelled.push(id); } }),
    interruptAllDirectThreads: async (id: string) => { if (id === "b") throw new Error("the engine did not answer"); },
    cancelDirectTurnDispatch: () => undefined,
  } as unknown as BotLifecycleRouteDeps);
  const sent: Array<{ status: number; body: unknown }> = [];
  await handler({
    req: { headers: { "content-type": "application/json" } } as unknown as IncomingMessage,
    res: {} as ServerResponse,
    path: "/api/local-computer/interrupt",
    method: "POST",
    json: ((_res: ServerResponse, status: number, body: unknown) => { sent.push({ status, body }); }) as RouteContext["json"],
  } as RouteContext);
  expect(sent).toEqual([{ status: 500, body: { error: "Could not stop Scout." } }]);
  expect(cancelled.sort()).toEqual(["run-a", "run-b"]);
});

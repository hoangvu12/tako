import { Readable } from "node:stream";
import { expect, it } from "vite-plus/test";

import type { RequestAuth } from "../request-auth.ts";
import { createAnswers } from "./answers.ts";

it("passes a use of the app on to the device that holds the open chat only when it is the owner's", async () => {
  const asked: string[] = [];
  const { presence } = createAnswers({
    threadElsewhere: () => "server",
    ask: async (device: string) => { asked.push(device); return { status: 200, type: "application/json", bytes: Buffer.from("{}") }; },
  } as unknown as Parameters<typeof createAnswers>[0]);
  const use = (auth: RequestAuth) => presence({
    req: Readable.from([Buffer.from(JSON.stringify({ threadId: "t1", timeZone: "Europe/London" }))]), auth, method: "POST", path: "/api/presence/active",
  } as never, new Map());
  await use({ kind: "loopback", scopes: ["client"], trust: "service" });
  expect(asked).toEqual([]);
  await use({ kind: "loopback", scopes: ["admin", "client"] });
  expect(asked).toEqual(["server"]);
});

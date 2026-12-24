import type { ServerResponse } from "node:http";
import { expect, it } from "vite-plus/test";

import type { RequestAuth } from "../request-auth.ts";
import { createComputerUseRoutes } from "./computer-use.ts";
import type { RouteContext } from "./table.ts";

const unused = () => { throw new Error("not asked for"); };

it.each([[true, 200, { picture: "miso/chat-1" }], [false, 403, { error: expect.any(String) }]])("shows what a bot sees to a person only (person: %s)", async (isPerson, status, body) => {
  const answers: unknown[] = [];
  const handler = createComputerUseRoutes({ view: unused, change: unused, inUse: unused, person: () => isPerson, picture: async (botId, threadId) => `${botId}/${threadId}` });
  await handler({
    path: "/api/bots/miso/computer-use/picture", url: new URL("http://localhost/api/bots/miso/computer-use/picture?threadId=chat-1"), method: "POST", auth: {} as RequestAuth,
    json: ((_res: ServerResponse, code: number, sent: unknown) => { answers.push([code, sent]); }) as RouteContext["json"],
  } as RouteContext);
  expect(answers).toEqual([[status, body]]);
});

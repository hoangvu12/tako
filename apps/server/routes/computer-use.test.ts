import { expect, it } from "vite-plus/test";

import type { ComputerMay, ComputerUseView } from "../../../packages/shared/computer-use.ts";
import { madeByPerson, type RequestAuth } from "../request-auth.ts";
import { createComputerUseRoutes } from "./computer-use.ts";

const PERSON: RequestAuth = { kind: "loopback", scopes: ["admin", "client"], relayedPerson: true };
const BOT_SHELL: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };

function server() {
  const may = new Map<string, ComputerMay>();
  const view = async (): Promise<ComputerUseView> => ({ unavailable: null, bots: [...may].map(([botId, said]) => ({ botId, may: said })) });
  const route = createComputerUseRoutes({
    view,
    change: async (_deviceId, botId, said) => {
      may.set(botId, said);
      return view();
    },
    inUse: () => null,
    person: (auth) => madeByPerson(auth, false),
  });
  return async (method: string, path: string, auth: RequestAuth, body?: unknown) => {
    let answer: [number, unknown] | undefined;
    await route({
      req: {} as never, res: {} as never, url: new URL(`http://x${path}`), path, method, auth,
      json: ((_res: unknown, status: number, value: unknown) => { answer = [status, value]; }) as never, readBody: (async () => body) as never,
    });
    return answer;
  };
}

it("lets the person say what a bot may do, and refuses the same from a bot's own shell", async () => {
  const ask = server();
  expect((await ask("PUT", "/api/computer-use/pc/bots/miso", BOT_SHELL, { may: "always" }))?.[0]).toBe(403);
  expect(await ask("GET", "/api/computer-use/pc", PERSON)).toEqual([200, { unavailable: null, bots: [] }]);

  expect(await ask("PUT", "/api/computer-use/pc/bots/miso", PERSON, { may: "never" })).toEqual([200, { unavailable: null, bots: [{ botId: "miso", may: "never" }] }]);
  expect((await ask("PUT", "/api/computer-use/pc/bots/miso", PERSON, { may: "chat" }))?.[0]).toBe(400);
  expect(await ask("GET", "/api/computer-use/pc", PERSON)).toEqual([200, { unavailable: null, bots: [{ botId: "miso", may: "never" }] }]);
});

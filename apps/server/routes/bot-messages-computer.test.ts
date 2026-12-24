import { rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { Store } from "../store.ts";
import { askToUseComputer, resolveYourComputerAsk } from "../your-computer-consent.ts";
import { createBotMessageRoutes, type BotMessageRouteDeps } from "./bot-messages.ts";
import { dispatchRoutes } from "./table.ts";

const ownShell = { kind: "loopback", scopes: ["admin"] } as RequestAuth;
const person = { ...ownShell, relayedPerson: true } as RequestAuth;
const servers: Server[] = [];
beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));
afterEach(async () => { await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done)))); });

async function askedFor() {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const bot = store.createBot({ name: "Nova" });
  const answer = askToUseComputer({ store }, bot, { threadId: bot.threadId, generation: "turn-1" }, { deviceId: "d1", name: "Workshop" });
  const { requestId } = store.messagesFor(bot.threadId).find((message) => message.card)!.card!;
  let auth = ownShell;
  const routes = [createBotMessageRoutes({
    store, desktopManaged: false, routines: () => ({}),
    requestBehavior: (value: unknown) => value,
    answeredIn: (threadId: string) => threadId,
    cardAnswerRefusal: () => null,
    answeringCardAs: (_auth: RequestAuth, _thread: string, _request: string, work: () => Promise<unknown>) => work(),
    resolveAndSendTrust: () => false,
    harnessCardOutcome: async (_thread: string, id: string, behavior: string, _message: unknown, always?: boolean) =>
      (resolveYourComputerAsk(id, behavior, always) ? "settled" : undefined),
  } as unknown as BotMessageRouteDeps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody })) json(res, 404, {});
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const respond = async (from: RequestAuth, body: object, headers: Record<string, string> = {}) => {
    auth = from;
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/threads/${bot.threadId}/respond`, {
      method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ requestId, ...body }),
    });
    return { status: response.status, ...await response.json() as { error?: string } };
  };
  return { answer, respond };
}

it("lets only the person say yes to a bot using their computer, whatever a bot's own shell claims to be", async () => {
  const { answer, respond } = await askedFor();
  const refused = { status: 403, error: "Only the person can let a bot use their computer, on its card." };
  expect(await respond(ownShell, { behavior: "allow", always: true })).toEqual(refused);
  expect(await respond(ownShell, { behavior: "allow" }, { origin: "http://localhost", "sec-fetch-site": "same-origin" })).toEqual(refused);
  expect(await respond(person, { behavior: "allow", always: true })).toMatchObject({ status: 200 });
  expect(await answer).toBe("always");
});

it("lets a sign-in that may only chat say yes for this chat, not for good", async () => {
  const chatOnly = { kind: "session", via: "bearer", scopes: ["client"] } as unknown as RequestAuth;
  const { answer, respond } = await askedFor();
  expect(await respond(chatOnly, { behavior: "allow", always: true })).toEqual({ status: 403, error: "Only the owner or an admin can always allow this. Allow it for this chat instead." });
  expect(await respond(chatOnly, { behavior: "allow" })).toMatchObject({ status: 200 });
  expect(await answer).toBe("chat");
});

it("takes a no from anyone", async () => {
  const { answer, respond } = await askedFor();
  expect(await respond(ownShell, { behavior: "deny" })).toMatchObject({ status: 200 });
  expect(await answer).toBe("deny");
});

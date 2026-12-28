import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { launchLinkedServers, type LinkedServer, type LinkedServers } from "../testing/linked-servers.ts";

const CAPABILITY_KEY = "screens-capability";
const REFUSED = { status: 403, body: { error: "Only a person can open another device's screen." } };
let linked: LinkedServers;
let asking: LinkedServer;
let watched: LinkedServer;

async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(`${asking.url}/api/${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() as any };
}
const screens = (action: string, body: unknown, headers?: Record<string, string>) => post(`screens/${watched.id}/${action}`, body, headers);
async function isShared(headers: Record<string, string> = {}) {
  const response = await fetch(`${asking.url}/api/screens/${watched.id}/sharing`, { headers });
  return { status: response.status, body: await response.json() as any };
}

async function signIn(): Promise<Record<string, string>> {
  const { code } = (await post("auth/pairing", { label: "The person", scopes: ["admin"] })).body;
  const { token } = (await post("auth/pair", { code, label: "The person" })).body;
  return { authorization: `Bearer ${token}` };
}
async function botToken(): Promise<Record<string, string>> {
  const { bot } = (await post("bots", { name: "Curious" })).body;
  const { token } = (await post("testing/internal-capability", { botId: bot.id, threadId: bot.threadId }, { "x-tako-test-capability": CAPABILITY_KEY })).body;
  expect(token).toEqual(expect.any(String));
  return { authorization: `Bearer ${token}` };
}

beforeAll(async () => {
  linked = await launchLinkedServers(["desktop-d", "server-a"], { env: { TAKO_TEST_INTERNAL_CAPABILITY_KEY: CAPABILITY_KEY } });
  [asking, watched] = linked.servers as [LinkedServer, LinkedServer];
}, 120_000);
afterAll(async () => { await linked?.close(); }, 60_000);

describe("another device's screen", () => {
  it("is refused to a bot, with its token or from its shell, whatever it asks for", async () => {
    const token = await botToken();
    const asks = { open: {}, still: { display: "1" }, watch: { id: "a", display: "1", offer: "v=0" }, stop: { id: "a" }, sharing: { on: true } };
    for (const [action, body] of Object.entries(asks)) {
      expect(await screens(action, body, token), action).toEqual(REFUSED);
      expect(await screens(action, body), action).toEqual(REFUSED);
      expect(await screens(action, body, { "x-tako-link-person": "1", "x-tako-person": "1" }), action).toEqual(REFUSED);
    }
  });

  it("tells a bot nothing about whether it is shared", async () => {
    expect(await isShared(await botToken())).toEqual(REFUSED);
    expect(await isShared()).toEqual(REFUSED);
  });

  it("is asked of that device's own app for a signed-in person", async () => {
    const person = await signIn(), notRunning = { status: 503, body: { error: "the app on server-a isn't running" } };
    expect(await screens("open", {}, person)).toEqual(notRunning);
    expect(await isShared(person)).toEqual(notRunning);
  });
});

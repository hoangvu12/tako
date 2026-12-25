import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { ONE_SKILL_LIST } from "../device-bots/serve.ts";
import { moveAbandon, moveBegin, moveFiles, moveRequest } from "./link-routes.ts";
import { createDeviceMoveSender, type SendDeps } from "./send.ts";

const EMBER = { id: "ember", name: "Ember", threadId: "t-ember" };
const ITEMS = { v: 1, items: [{ key: "bot:ember", kind: "bot", label: "Ember", id: "ember", parts: { soul: "h:1" } }] };
const PHOTO = { path: "workspaces/ember/photo.png", size: 5_000_000, sha256: "a".repeat(64) };
const cleanups: Array<() => void> = [];
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });

function thisDevice(files: () => unknown[]): Promise<string> {
  const answers: Record<string, unknown> = {
    "/api/cloud-send": ITEMS,
    "/api/bots": { bots: [EMBER] },
    "/api/cloud-send/chats": { v: 1, conversations: [], attachments: [] },
    "/api/cloud-send/memory": { v: 1, files: [], journal: [], about: { learned: [], removed: [] }, teams: [] },
  };
  const server: Server = createServer((req, res) => {
    const path = req.url!.split("?")[0]!;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(path === "/api/cloud-send/files" ? { v: 1, files: files() } : answers[path] ?? {}));
  });
  cleanups.push(() => server.close());
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));
}

function almostFullDevice(route: unknown, input: any) {
  if (route !== moveRequest) return { missing: [] };
  const path = input.route.split("?")[0];
  if (path === "/.well-known/tako/environment") return { status: 200, body: { capabilities: { move: 1 } } };
  if (path === "/api/cloud-send") return { status: 200, body: ITEMS };
  if (path === "/api/cloud-send/files") return { status: 200, body: { v: 1, files: [], space: { freeBytes: 1_000_000, volumeBytes: 1e12 } } };
  return { status: 200, body: {} };
}

async function sender(answer: (route: unknown, input: any) => unknown, files = () => [PHOTO]) {
  const dataDir = mkdtempSync(join(tmpdir(), "tako-move-send-"));
  cleanups.push(() => rmSync(dataDir, { recursive: true, force: true }));
  const call = vi.fn(async (_to: string, route: { name: string }, input: unknown) => route.name === "app-features" ? { features: [ONE_SKILL_LIST] } : answer(route, input));
  const { routes } = createDeviceMoveSender({
    dataDir, loopbackUrl: await thisDevice(files),
    link: { id: "here", devices: () => [{ id: "desk", name: "Desk", online: true }], call },
    store: { bot: () => EMBER, patchBot: () => EMBER, messagesFor: () => [] },
    sessions: { issue: () => ({ token: "t", session: { id: "s" } }), revoke: () => {}, list: () => [] },
    routines: () => null, webhooks: () => null, busy: () => false, openJob: () => undefined, staysBehind: async () => [], tell: () => {},
  } as unknown as SendDeps);
  const ask = async (method: string) => {
    let said: any;
    await routes({ method, path: "/api/device-moves/ember", url: new URL("http://tako/api/device-moves/ember"), req: {}, res: {}, auth: { kind: "loopback", scopes: [], fromPerson: true },
      readBody: async () => ({ deviceId: "desk" }), json: (_res: unknown, status: number, body: unknown) => { said = { status, body }; } } as never);
    return said;
  };
  return { ask, begun: () => call.mock.calls.filter(([, route]) => route === moveBegin).length };
}

describe("moving a bot to another device", () => {
  it("stops with the reason when the other device has no room for its files", async () => {
    const { ask } = await sender(almostFullDevice);
    expect(await ask("POST")).toMatchObject({ status: 202 });
    await vi.waitFor(async () => expect((await ask("GET")).body.move).toMatchObject({ state: "failed", error: expect.stringContaining("does not have enough space") }), { timeout: 5_000 });
  });

  it("stops with the same reason when only a file made during the copy no longer fits", async () => {
    let copied = false;
    const { ask } = await sender((route, input) => { copied ||= route === moveFiles; return almostFullDevice(route, input); }, () => copied ? [PHOTO] : []);
    expect(await ask("POST")).toMatchObject({ status: 202 });
    await vi.waitFor(async () => expect((await ask("GET")).body.move.state).toBe("failed"), { timeout: 5_000 });
    expect(copied).toBe(true);
    expect((await ask("GET")).body.move.error).toContain("does not have enough space");
  });

  it("starts again when asked while the failed move is still being cleaned up there", async () => {
    let cleanUp!: (answer: unknown) => void;
    const cleanedUp = new Promise<unknown>((resolve) => { cleanUp = resolve; });
    const { ask, begun } = await sender((route) => {
      if (route === moveBegin) throw new Error("The other device refused.");
      return route === moveAbandon ? cleanedUp : {};
    });
    await ask("POST");
    await vi.waitFor(async () => expect((await ask("GET")).body.move.state).toBe("failed"));
    expect(await ask("POST")).toMatchObject({ status: 202, body: { move: { state: "moving" } } });
    expect(begun()).toBe(1);
    cleanUp({});
    await vi.waitFor(async () => expect((await ask("GET")).body.move.state).toBe("failed"));
    expect(begun()).toBe(2);
  });
});
